import test from 'node:test'
import assert from 'node:assert/strict'
import {
  closeChatGreetDialog,
  CHAT_GREET_DIALOG_SELECTOR,
  CHAT_GREET_DIALOG_STAY_SELECTOR,
  CHAT_GREET_DIALOG_MOCK_CLOSE_SELECTOR
} from '../chat-greet-dialog.mjs'
import {
  matchesExcludedWord,
  buildExcludeKeywordsLookahead,
  upgradeExcludeLookaheads
} from '../exclude-keyword-regexp.mjs'
import { requiredJobConditionReasons } from '../job-filter-config.mjs'
import {
  LEAST_ACTIVE_INDEX,
  resolveActiveIndex,
  isBossNotActive
} from '../boss-activeness.mjs'
import { parseLlmJson } from '../llm-json.mjs'
import {
  BOSS_POSITION_TYPES,
  BOSS_POSITION_TYPE_STATS,
  buildJobTypeRegExpFromNames,
  buildJobTypeRegExpFromSelection,
  collectBossPositionTypeNamesByCodes,
  findCommonBossPositionTypeAncestorName,
  buildBossJobTypeCatalogText
} from '../boss-position-types.mjs'
import { createTimedRest } from '../timed-rest.mjs'
import { beginBrowserAttempt, abortBrowserAttempt, sleep as attemptSleep } from '../attempt-sleep.mjs'

test('closeChatGreetDialog prefers live .zp-start-chat-greet-dialog stay button and uses Puppeteer waitForFunction arg order', async () => {
  let clicked = 0
  let disposed = 0
  let waitArgs = null
  const btn = {
    async click() { clicked += 1 },
    async dispose() { disposed += 1 }
  }
  const page = {
    async $(selector) {
      if (selector === CHAT_GREET_DIALOG_STAY_SELECTOR) return btn
      return null
    },
    async waitForFunction(fn, options, arg) {
      waitArgs = { fn, options, arg }
      return true
    }
  }
  const closed = await closeChatGreetDialog(page, { timeout: 2500, waitMs: 0 })
  assert.equal(closed, true)
  assert.equal(clicked, 1)
  assert.equal(disposed, 1)
  assert.equal(waitArgs.options.timeout, 3000)
  assert.equal(waitArgs.arg, CHAT_GREET_DIALOG_SELECTOR)
})

test('closeChatGreetDialog supports legacy .greet-boss-dialog and custom clickElement', async () => {
  const clickedTargets = []
  const btn = { async dispose() {} }
  const page = {
    async $(selector) {
      if (selector === CHAT_GREET_DIALOG_MOCK_CLOSE_SELECTOR) return btn
      return null
    },
    async waitForFunction() { return true }
  }
  const closed = await closeChatGreetDialog(page, {
    waitMs: 0,
    clickElement: async (_p, el) => clickedTargets.push(el)
  })
  assert.equal(closed, true)
  assert.deepEqual(clickedTargets, [btn])
})

test('closeChatGreetDialog returns false when no greet dialog is present', async () => {
  const page = { async $() { return null }, async waitForFunction() { throw new Error('should not wait') } }
  assert.equal(await closeChatGreetDialog(page), false)
})

test('exclude keyword matcher respects Chinese negation prefixes and suffixes', () => {
  assert.equal(matchesExcludedWord('某外包项目驻场开发', '外包'), true)
  assert.equal(matchesExcludedWord('正规自研团队，非外包，五险一金', '外包'), false)
  assert.equal(matchesExcludedWord('我们不是外包公司，直签', '外包'), false)
  assert.equal(matchesExcludedWord('不接受外包，外包勿扰', '外包'), false)
  assert.equal(matchesExcludedWord('远程办公无需驻场', '驻场'), false)
  assert.equal(matchesExcludedWord('非外包团队，但需要外包驻场支持', '外包'), true)
})

test('upgradeExcludeLookaheads upgrades legacy exclude lookahead and requiredJobConditionReasons uses negation-aware matching', () => {
  const legacy = '^(?!.*(外包|驻场)).*$'
  const upgraded = upgradeExcludeLookaheads(legacy)
  assert.notEqual(upgraded, legacy)
  const re = new RegExp(upgraded, 'i')
  assert.equal(re.test('自研岗位，非外包，无需驻场'), true)
  assert.equal(re.test('银行驻场外包开发'), false)

  const lookahead = buildExcludeKeywordsLookahead(['外包', '驻场'])
  const combined = new RegExp(`^${lookahead}.*$`, 'i')
  assert.equal(combined.test('不是外包，无驻场'), true)
  assert.equal(combined.test('驻场开发'), false)

  const reasonsOk = requiredJobConditionReasons(
    { jobInfo: { jobName: 'Java 开发（非外包）', postDescription: '公司直招，非外包，无需驻场' } },
    { excludedWords: ['外包', '驻场'] }
  )
  assert.deepEqual(reasonsOk, [])

  const reasonsHit = requiredJobConditionReasons(
    { jobInfo: { jobName: 'Java 开发', postDescription: '银行项目外包驻场' } },
    { excludedWords: ['外包', '驻场'] }
  )
  assert.equal(reasonsHit.length, 1)
  assert.match(reasonsHit[0], /屏蔽词/)
})

test('boss activeness defaults empty and unknown values to least active and warns only on unknown non-empty values', () => {
  const warnings = []
  assert.deepEqual(resolveActiveIndex(null), { index: LEAST_ACTIVE_INDEX, recognized: false, missing: true })
  assert.deepEqual(resolveActiveIndex(''), { index: LEAST_ACTIVE_INDEX, recognized: false, missing: true })
  assert.equal(isBossNotActive(null, 7, { onUnknownDesc: (d) => warnings.push(d) }), true)
  assert.equal(isBossNotActive('', 7, { onUnknownDesc: (d) => warnings.push(d) }), true)
  assert.deepEqual(warnings, [])

  assert.deepEqual(resolveActiveIndex('神秘未知活跃状态'), { index: LEAST_ACTIVE_INDEX, recognized: false, missing: false })
  assert.equal(isBossNotActive('神秘未知活跃状态', 7, { onUnknownDesc: (d) => warnings.push(d) }), true)
  assert.deepEqual(warnings, ['神秘未知活跃状态'])

  assert.equal(isBossNotActive('刚刚活跃', 7), false)
  assert.equal(isBossNotActive('半年前活跃', 7), true)
  assert.equal(isBossNotActive(undefined, 7), true)
  assert.equal(isBossNotActive('刚刚活跃', 0), false)
})

test('parseLlmJson extracts JSON from prose, multiple fences, and nested string braces', () => {
  assert.deepEqual(parseLlmJson('{"response":"你好"}'), { response: '你好' })
  assert.deepEqual(
    parseLlmJson('好的，思考完毕。\n```txt\nnot json\n```\n```json\n{"response":"熟悉 {Vue} 与 \\"TS\\""}\n```\n祝好！'),
    { response: '熟悉 {Vue} 与 "TS"' }
  )
  assert.deepEqual(
    parseLlmJson('说明：{无效片段}，最终结果：{"match":true,"reason":"符合 {核心} 技能"}'),
    { match: true, reason: '符合 {核心} 技能' }
  )
  assert.throws(() => parseLlmJson(null), /字符串/)
  assert.throws(() => parseLlmJson('没有任何 JSON'), /可解析/)
})

test('BOSS official position types tree loads 1,287 nodes and builds stable longest-first exact regex', () => {
  assert.ok(Array.isArray(BOSS_POSITION_TYPES) && BOSS_POSITION_TYPES.length >= 10)
  assert.equal(BOSS_POSITION_TYPE_STATS.total, 1287)
  assert.equal(BOSS_POSITION_TYPE_STATS.maxDepth, 3)

  const regex = buildJobTypeRegExpFromNames(['Java', 'JavaScript', 'C++', 'java'])
  assert.equal(regex, '^(?:JavaScript|Java|C\\+\\+)$')
  const compiled = new RegExp(regex, 'i')
  assert.equal(compiled.test('JavaScript'), true)
  assert.equal(compiled.test('C++'), true)
  assert.equal(compiled.test('Java架构师'), false)

  const firstTop = BOSS_POSITION_TYPES[0]
  const selected = collectBossPositionTypeNamesByCodes([firstTop.code])
  assert.ok(selected.includes(firstTop.name))
  assert.ok(selected.length > 1)
  assert.ok(buildJobTypeRegExpFromSelection([firstTop.code]).startsWith('^(?:'))
  assert.ok(buildBossJobTypeCatalogText().includes(firstTop.name))
  assert.equal(typeof findCommonBossPositionTypeAncestorName(['Java', 'Python']), 'string')
})

test('createTimedRest supports early skip without aborting attempt and still runs onExit', async () => {
  let fakeNow = 0
  let enterData = null
  let exitData = null
  let sleepSignalAborted = false
  let releaseSleep
  const checkpoint = createTimedRest({
    enabled: true,
    workMinutes: 10,
    restMinutes: 5,
    now: () => fakeNow,
    sleep: (_ms, signal) =>
      new Promise((resolve) => {
        signal?.addEventListener('abort', () => {
          sleepSignalAborted = true
          resolve()
        })
        releaseSleep = resolve
      }),
    onEnter: async (data) => { enterData = data },
    onExit: async (data) => { exitData = data }
  })

  await checkpoint()
  assert.equal(enterData, null)
  fakeNow = 10 * 60000
  const running = checkpoint()
  await new Promise((r) => setTimeout(r, 10))
  assert.equal(checkpoint.isResting(), true)
  assert.ok(enterData.startedAt > 0 && enterData.until > enterData.startedAt)
  assert.equal(enterData.durationMs, 5 * 60000)

  assert.equal(checkpoint.skip(), true)
  await running
  assert.equal(checkpoint.isResting(), false)
  assert.equal(sleepSignalAborted, true)
  assert.deepEqual(exitData, { skipped: true })
  releaseSleep?.()

  // Monotonic clock was reset at exit, so immediate next checkpoint does not re-enter rest.
  enterData = null
  await checkpoint()
  assert.equal(enterData, null)
})

test('attemptSleep extraSignal wakes early cleanly while abortBrowserAttempt throws AUTO_CHAT_ATTEMPT_CLOSED', async () => {
  beginBrowserAttempt()
  const restCtrl = new AbortController()
  setTimeout(() => restCtrl.abort(), 10)
  await attemptSleep(60_000, restCtrl.signal)

  beginBrowserAttempt()
  const p = attemptSleep(60_000)
  setTimeout(() => abortBrowserAttempt(), 10)
  await assert.rejects(p, /AUTO_CHAT_ATTEMPT_CLOSED/)
})
