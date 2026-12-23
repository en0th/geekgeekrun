import test from 'node:test'
import assert from 'node:assert/strict'

import {
  normalizeExtraSalaryPeriods,
  matchesMultiPeriodSalary,
  formatSalaryYuanHint
} from '../salary-filter.mjs'
import { matchesSalary } from '../job-filter-config.mjs'
import {
  pickFilterExplanationConfig,
  buildFilterExplanationMessages
} from '../filter-explainer.mjs'
import {
  buildSearchConditionGenerationMessages,
  parseAndNormalizeSearchGeneration
} from '../search-condition-generator.mjs'
import {
  LlmJobFilterError,
  applyCollectModeSafety,
  classifyJobListWithLlm,
  classifyJobDetailWithLlm
} from '../llm-job-filter.mjs'
import {
  buildVerificationCacheEntry,
  buildListVerificationJobSnapshot,
  createMemoryAiFilterLruCache
} from '../ai-filter-verification-cache.mjs'
import { createTwoStageAiJobMatcher } from '../ai-job-matcher.mjs'

test('multi-period salary filter supports simultaneous month+day periods, fails closed on PUA, and formats Yuan hints', () => {
  const extra = normalizeExtraSalaryPeriods([
    { unit: 'day', enabled: true, low: 200, high: 400 },
    { unit: 'day', enabled: true, low: 500, high: 100 }, // duplicate unit ignored
    { unit: 'hour', enabled: true, low: 80, high: 40 } // reversed bounds normalized
  ])
  assert.equal(extra.length, 2)
  assert.deepEqual(extra[1], { unit: 'hour', code: 4, enabled: true, low: 40, high: 80 })

  const primary = { unit: 'month', low: 25, high: 40 }
  // Full-time monthly salary matches primary
  assert.equal(matchesMultiPeriodSalary('25-40K·14薪', primary, extra), true)
  // Internship daily salary matches extra period simultaneously
  assert.equal(matchesMultiPeriodSalary('250-300元/天', primary, extra), true)
  // Daily salary below extra low bound is rejected
  assert.equal(matchesMultiPeriodSalary('100-150元/天', primary, extra), false)
  // Hourly salary matches normalized extra hour period
  assert.equal(matchesMultiPeriodSalary('50元/时', primary, extra), true)
  // PUA obfuscated salary MUST fail closed
  assert.equal(matchesMultiPeriodSalary('\uE031\uE035-\uE032\uE035K', primary, extra), false)

  // matchesSalary in job-filter-config.mjs honors extraPeriods
  assert.equal(matchesSalary('250元/天', { low: 25, high: 40, unit: 1, extraPeriods: extra }), true)
  assert.equal(matchesSalary('120元/天', { low: 25, high: 40, unit: 1, extraPeriods: extra }), false)

  // Live Yuan hints
  assert.match(formatSalaryYuanHint('month', 25000, 40000), /25 – 40 K\/月/)
  assert.match(formatSalaryYuanHint('month', 25000, 40000), /30\.0 – 48\.0 万\/年/)
  assert.match(formatSalaryYuanHint('year', 36, 48), /30,000 – 40,000 元\/月/)
  assert.match(formatSalaryYuanHint('day', 200, 300), /元\/月/)
  assert.match(formatSalaryYuanHint('hour', 50, null), /≥/)
  assert.equal(formatSalaryYuanHint('month', null, null), '')
})

test('filter-explainer strips secrets and keeps only whitelisted filter fields', () => {
  const safe = pickFilterExplanationConfig({
    runMode: 'collect',
    titles: ['前端工程师'],
    cities: ['上海'],
    low: 25000,
    high: 40000,
    extraSalaryPeriods: [{ unit: 'day', enabled: true, low: 200, high: 350 }],
    providerApiSecret: 'sk-super-secret',
    cookies: [{ name: 'wt2', value: 'cookie-secret' }],
    groupRobotAccessToken: 'dingtalk-secret'
  })
  assert.equal(safe.runMode, 'collect')
  assert.deepEqual(safe.titles, ['前端工程师'])
  assert.equal('providerApiSecret' in safe, false)
  assert.equal('cookies' in safe, false)
  assert.equal('groupRobotAccessToken' in safe, false)

  const messages = buildFilterExplanationMessages(safe)
  assert.equal(messages.length, 2)
  assert.equal(messages[0].role, 'system')
  assert.equal(messages[1].role, 'user')
  assert.doesNotMatch(messages[1].content, /sk-super-secret|cookie-secret|dingtalk-secret/)
})

test('search-condition-generator rejects empty input and strictly normalizes LLM JSON output', () => {
  assert.throws(
    () => buildSearchConditionGenerationMessages({ userIntent: '   ', currentForm: {} }),
    /SEARCH_GENERATION_INPUT_EMPTY/
  )

  const msgs = buildSearchConditionGenerationMessages({ userIntent: '想在上海找前端岗位，3年经验，25k-40k，不要外包' })
  assert.equal(msgs.length, 2)

  const parsed = parseAndNormalizeSearchGeneration(
    '好的，下面是为您生成的配置建议：\n```json\n' +
      JSON.stringify({
        searchKeywords: ['前端开发', '前端开发', 'TypeScript工程师'],
        titles: ['前端', 'Vue'],
        cities: ['上海市', '杭州市', '上海'],
        experience: ['3-5年', '火星经验', '1-3年'],
        excludedWords: ['外包', '驻场', '外包'],
        salary: { unit: 'month', low: 45000, high: 25000 },
        summary: '上海/杭州中高级前端岗位，避开外包'
      }) +
      '\n```'
  )

  assert.deepEqual(parsed.searchKeywords, ['前端开发', 'TypeScript工程师'])
  assert.deepEqual(parsed.cities, ['上海', '杭州'])
  assert.deepEqual(parsed.experience, ['3-5年', '1-3年'])
  assert.deepEqual(parsed.excludedWords, ['外包', '驻场'])
  assert.deepEqual(parsed.salary, { unit: 'month', low: 25000, high: 45000 })
  assert.equal(parsed.summary, '上海/杭州中高级前端岗位，避开外包')
})

test('two-stage AI job matcher enforces Collect-Only safety, LRU caching, and truncation guidance', async () => {
  const llmConfig = {
    providerCompleteApiUrl: 'https://api.example.com/v1/chat/completions',
    model: 'deepseek-reasoner',
    maxTokens: 8192
  }

  let calls = 0
  const evaluatedEvents = []
  const mockRequest = async (_cfg, messages) => {
    calls += 1
    const sys = messages[0].content
    if (sys.includes('当前阶段是列表粗筛')) {
      return {
        choices: [
          {
            finish_reason: 'stop',
            message: {
              reasoning_content: '列表粗筛推理过程',
              content: JSON.stringify({
                match: [{ index: 0, score: 88, explain: '栈匹配度高', reason: '' }],
                mismatch: [
                  {
                    index: 1,
                    score: 15,
                    reasonType: 'company',
                    explain: '外包公司不符合',
                    reason: '属于驻场外包',
                    shouldMarkNotSuit: true
                  }
                ],
                unknown: []
              })
            }
          }
        ]
      }
    }
    return {
      choices: [
        {
          finish_reason: 'stop',
          message: {
            reasoning_content: '详情精审推理过程',
            content: JSON.stringify({
              match: false,
              score: 30,
              reasonType: 'jobDetail',
              explain: 'JD 要求驻场',
              reason: '明确要求长期驻场',
              shouldMarkNotSuit: true
            })
          }
        }
      ]
    }
  }

  const jobs = [
    { encryptJobId: 'j-1', brandName: '科技公司A', jobName: '高级前端', salaryDesc: '30-45K', cityName: '上海' },
    { encryptJobId: 'j-2', brandName: '某外包B', jobName: '前端外包', salaryDesc: '18-25K', cityName: '上海' }
  ]

  const matcher = createTwoStageAiJobMatcher({
    llmConfig,
    prompt: '上海中高级前端，拒绝外包',
    resumes: [
      {
        id: 'r1',
        alias: '前端简历',
        enabled: true,
        content: { name: '张三', expectJob: '前端架构师', userDescription: '电话 13800138000，精通 Vue/TS' }
      }
    ],
    useResume: true,
    isCollectMode: true,
    cache: createMemoryAiFilterLruCache({ maxEntries: 100 }),
    request: mockRequest,
    retries: 0,
    onMatchEvaluated: (ev) => evaluatedEvents.push(ev)
  })

  // First list batch calls LLM and enforces Collect-Only safety (shouldMarkNotSuit MUST be false!)
  const list1 = await matcher.evaluateListBatch(jobs)
  assert.equal(calls, 1)
  assert.equal(list1[0].status, 'match')
  assert.equal(list1[0].matchScore, 88)
  assert.equal(list1[0].cacheHit, false)
  assert.equal(list1[1].status, 'mismatch')
  assert.equal(list1[1].shouldMarkNotSuit, false, 'Collect-Only MUST force shouldMarkNotSuit=false on list stage')

  // Second identical list batch MUST hit LRU cache without calling LLM again
  const list2 = await matcher.evaluateListBatch(jobs)
  assert.equal(calls, 1)
  assert.equal(list2[0].cacheHit, true)
  assert.equal(list2[1].cacheHit, true)
  assert.equal(list2[1].shouldMarkNotSuit, false)

  // Detail stage also enforces Collect-Only safety and caches result
  const detailJob = { ...jobs[0], postDescription: '需要长期驻场客户现场开发' }
  const d1 = await matcher.evaluateJobDetail(detailJob)
  assert.equal(calls, 2)
  assert.equal(d1.status, 'mismatch')
  assert.equal(d1.shouldMarkNotSuit, false, 'Collect-Only MUST force shouldMarkNotSuit=false on detail stage')
  assert.equal(d1.thinkingContent, '详情精审推理过程')

  const d2 = await matcher.evaluateJobDetail(detailJob)
  assert.equal(calls, 2)
  assert.equal(d2.cacheHit, true)
  assert.equal(evaluatedEvents.length, 3)

  // Direct applyCollectModeSafety check
  assert.equal(applyCollectModeSafety({ status: 'mismatch', shouldMarkNotSuit: true }, false).shouldMarkNotSuit, true)
  assert.equal(applyCollectModeSafety({ status: 'mismatch', shouldMarkNotSuit: true }, true).shouldMarkNotSuit, false)

  // Cache key invalidation when prompt, model, or resumeHash changes
  const baseKey = buildVerificationCacheEntry({
    stage: 'list',
    llmConfig,
    prompt: 'P1',
    encryptJobId: 'j-1',
    jobSnapshot: buildListVerificationJobSnapshot(jobs[0]),
    resumeHash: 'r-hash-1'
  }).cacheKey
  const promptChangedKey = buildVerificationCacheEntry({
    stage: 'list',
    llmConfig,
    prompt: 'P2',
    encryptJobId: 'j-1',
    jobSnapshot: buildListVerificationJobSnapshot(jobs[0]),
    resumeHash: 'r-hash-1'
  }).cacheKey
  const resumeChangedKey = buildVerificationCacheEntry({
    stage: 'list',
    llmConfig,
    prompt: 'P1',
    encryptJobId: 'j-1',
    jobSnapshot: buildListVerificationJobSnapshot(jobs[0]),
    resumeHash: 'r-hash-2'
  }).cacheKey
  assert.notEqual(baseKey, promptChangedKey)
  assert.notEqual(baseKey, resumeChangedKey)

  // Truncation detection (finish_reason === 'length') raises actionable LlmJobFilterError with truncated=true
  await assert.rejects(
    classifyJobListWithLlm({
      llmConfig,
      prompt: '前端',
      jobs,
      retries: 0,
      logger: { error() {} },
      request: async () => ({
        choices: [{ finish_reason: 'length', message: { content: '{"match":[{"index":0' } }]
      })
    }),
    (err) => err instanceof LlmJobFilterError && err.truncated === true && err.code === 'LLM_OUTPUT_TRUNCATED'
  )

  await assert.rejects(
    classifyJobDetailWithLlm({
      llmConfig,
      prompt: '前端',
      job: detailJob,
      retries: 0,
      logger: { error() {} },
      request: async () => ({
        choices: [{ finish_reason: 'length', message: { content: '{"match":tr' } }]
      })
    }),
    (err) => err instanceof LlmJobFilterError && err.truncated === true
  )
})
