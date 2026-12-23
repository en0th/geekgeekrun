import { completes, extractReasoningContent } from '@geekgeekrun/utils/gpt-request.mjs'
import { parseLlmJson } from './llm-json.mjs'

export { parseLlmJson }

/**
 * 两阶段 AI 职位匹配引擎（列表粗筛 + 详情精审）。
 * 纯 ESM，与浏览器引擎（Puppeteer）完全解耦；无任何埋点或遥测。
 * Collect-Only 模式下强制禁止打招呼与标记不合适（applyCollectModeSafety）。
 */

export const LLM_LIST_REASON_TYPES = Object.freeze([
  'company',
  'experience',
  'education',
  'salary',
  'city',
  'other'
])

export const LLM_DETAIL_REASON_TYPES = Object.freeze(['jobDetail', 'active', 'other'])

export const SALARY_MATCH_RULE_TEXT =
  '薪资按区间相交判定（边界含端点）：「N以上」视为 [N, 正无穷)，「N以下」视为 [0, N]，「A-B」视为 [A, B]；' +
  '职位标注的区间与用户期望区间有任何重叠（包括只在端点相等）就算薪资符合。' +
  '月薪 K 与年包（万）按「月薪 × 发薪月数 ÷ 10」折算成万元/年后再比较，未写发薪月数按 12 个月算；' +
  '月薪 K / 元每月 / 元每周 / 元每天 / 元每小时之间不要直接比较数字，只在同一种计薪方式内比较；' +
  '职位薪资文案解析不出区间时，不要据此判为不符合。'

export const EXPERIENCE_MATCH_RULE_TEXT =
  '工作经验按区间相交判定（边界含端点）：「A-B 年」视为 [A, B]，「N 年以上」视为 [N, 正无穷)，「N 年以内」视为 [0, N]；' +
  '职位的经验要求区间与用户期望区间有任何重叠就算经验符合；「经验不限」「在校/应届」视为不设经验限制。'

export const JOB_DIRECTION_RULE_TEXT =
  '字段对应关系：jobName 是职位名称，positionName 是 BOSS 职位类型分类，postDescription 是职位描述。' +
  '判断职位是否属于用户要求的职业方向时，以职位描述里的实际职责、工作内容与所需技能为主要依据。'

export const EXCLUSION_RULE_TEXT =
  '用户要求排除某类职位或公司时，按职位描述的主要职责、岗位性质与公司性质判断，不要按关键词字面匹配：' +
  '如“非外包/无需驻场”或协作对象中提及排除词，不应误判不符合；无法判断时用 unknown。'

export const RESUME_MATCH_RULE_TEXT =
  '用户可能提供一份或多份脱敏简历作为候选人背景（以「# 简历：别名」分节）。多份简历视为同一候选人的不同版本，任意一份匹配即可。用户筛选要求优先，不得在 explain 或 reason 里粘贴简历原文。'

export const LLM_FILTER_PROMPT_VERSION = 5
export const DEFAULT_JOB_FILTER_MAX_TOKENS = 16384

export class LlmJobFilterError extends Error {
  constructor(message, { cause, truncated = false } = {}) {
    super(message)
    this.name = 'LlmJobFilterError'
    this.code = truncated ? 'LLM_OUTPUT_TRUNCATED' : 'LLM_UNAVAILABLE'
    this.truncated = truncated
    if (cause) this.cause = cause
  }
}

function isUsableLlmConfig(config) {
  if (!config || typeof config !== 'object') return false
  return (
    typeof config.providerCompleteApiUrl === 'string' &&
    /^https?:\/\//.test(config.providerCompleteApiUrl) &&
    typeof config.model === 'string' &&
    config.model.trim().length > 0
  )
}

export function hasUsableLlmConfig(list) {
  if (!Array.isArray(list) || list.length === 0) return false
  if (list.length === 1) return isUsableLlmConfig(list[0])
  return list.some((it) => it?.enabled === true && isUsableLlmConfig(it))
}

export function pickUsableLlmConfig(list) {
  if (!Array.isArray(list) || list.length === 0) return null
  if (list.length === 1) return isUsableLlmConfig(list[0]) ? list[0] : null
  return list.find((it) => it?.enabled === true && isUsableLlmConfig(it)) ?? null
}

function truncate(value, max) {
  const text = typeof value === 'string' ? value : ''
  return text.length > max ? `${text.slice(0, max)}…` : text
}

export function toListJobView(job) {
  return {
    index: job.__index,
    id: job.encryptJobId ?? job.encryptId ?? '',
    company: job.brandName ?? job.companyName ?? '',
    jobName: job.jobName ?? job.positionName ?? '',
    experience: job.jobExperience ?? job.experienceName ?? '',
    degree: job.degreeName ?? job.degree ?? job.jobDegree ?? '',
    salary: job.salaryDesc ?? job.salary ?? '',
    city: job.cityName ?? job.city ?? ''
  }
}

export function pickUnanalyzedJobs(jobs, analyzedJobIds) {
  return (jobs ?? []).filter((job) => job?.encryptJobId && !analyzedJobIds.has(job.encryptJobId))
}

export function toDetailJobView(job) {
  return {
    ...job,
    postDescription: truncate(job?.postDescription, 4000)
  }
}

function userPayloadWithResume(payload, resumeMarkdown) {
  const resume = typeof resumeMarkdown === 'string' ? resumeMarkdown.trim() : ''
  return resume ? { ...payload, 我的简历: resume } : payload
}

export function buildListFilterMessages({ prompt, jobs, resumeMarkdown = '' }) {
  const views = (jobs ?? []).map((job, index) => toListJobView({ ...job, __index: index }))
  const hasResume = typeof resumeMarkdown === 'string' && resumeMarkdown.trim() !== ''
  return [
    {
      role: 'system',
      content: [
        '你是职位筛选器。只依据用户要求和职位字段判断，不要臆测。',
        '当前阶段是列表粗筛，只能依据可见字段：职位 id、公司、职位名称、工作经验、学历、薪资、工作地。',
        '详情页才有的信息（BOSS 活跃度、职位描述、职位类型等）不参与列表判定；只要列表可见字段没有明确违反用户要求，就放进 match 进入详情复核。',
        SALARY_MATCH_RULE_TEXT,
        EXPERIENCE_MATCH_RULE_TEXT,
        ...(hasResume ? [RESUME_MATCH_RULE_TEXT] : []),
        '输出必须是严格 JSON（不要 markdown 代码块、不要解释），结构：',
        '{"match":[{"index":0,"score":85,"explain":"...","reason":"..."}],"mismatch":[{"index":1,"score":20,"reasonType":"company|experience|education|salary|city|other","explain":"...","reason":"...","shouldMarkNotSuit":false}],"unknown":[2]}',
        'index 是本次 jobs 数组的 0-based 下标，score 是 0-100 整数，explain 是一句话见解，reason 是不符合时的具体理由。',
        '如果用户没有要求标记，shouldMarkNotSuit 一律 false。'
      ].join('\n')
    },
    {
      role: 'user',
      content: JSON.stringify(
        userPayloadWithResume({ 用户筛选要求: prompt, 职位列表: views }, resumeMarkdown)
      )
    }
  ]
}

export function buildDetailFilterMessages({ prompt, job, resumeMarkdown = '' }) {
  const hasResume = typeof resumeMarkdown === 'string' && resumeMarkdown.trim() !== ''
  return [
    {
      role: 'system',
      content: [
        '你是职位筛选器。只依据用户要求和职位详情判断，不要臆测。',
        '当前阶段依据：职位名称、职位类型、职位描述、BOSS 活跃度（也可参考公司、经验、学历、薪资、工作地）。',
        SALARY_MATCH_RULE_TEXT,
        EXPERIENCE_MATCH_RULE_TEXT,
        JOB_DIRECTION_RULE_TEXT,
        EXCLUSION_RULE_TEXT,
        ...(hasResume ? [RESUME_MATCH_RULE_TEXT] : []),
        '输出必须是严格 JSON（不要 markdown 代码块、不要解释），结构：',
        '{"match":true,"score":85,"reasonType":"jobDetail|active|other","explain":"...","reason":"...","shouldMarkNotSuit":false}',
        'match 只能是 true / false / null：null 表示信息不足，调用方会跳过。',
        '只有 match=false 且用户要求标记时，shouldMarkNotSuit 才为 true。'
      ].join('\n')
    },
    {
      role: 'user',
      content: JSON.stringify(
        userPayloadWithResume({ 用户筛选要求: prompt, 职位详情: toDetailJobView(job) }, resumeMarkdown)
      )
    }
  ]
}

function normalizeEntry(entry) {
  if (typeof entry === 'number') return { index: entry }
  if (entry && typeof entry === 'object') return entry
  return null
}

function normalizeMatchScore(value) {
  const score = Number(value)
  if (!Number.isFinite(score)) return -1
  return Math.max(0, Math.min(100, Math.round(score)))
}

function normalizeExplain(value) {
  return typeof value === 'string' ? value : ''
}

export function applyCollectModeSafety(decision, isCollectMode = false) {
  if (!isCollectMode || !decision || typeof decision !== 'object') return decision
  return { ...decision, shouldMarkNotSuit: false }
}

export function normalizeListDecision(payload, count, { isCollectMode = false } = {}) {
  const decisions = Array.from({ length: count }, () => ({
    status: 'unknown',
    reasonType: 'other',
    matchScore: -1,
    explain: '',
    reason: '',
    shouldMarkNotSuit: false
  }))
  if (!payload || typeof payload !== 'object') return decisions

  const seen = new Set()
  const take = (entry, status) => {
    const normalized = normalizeEntry(entry)
    if (!normalized) return
    const index = Number(normalized.index)
    if (!Number.isInteger(index) || index < 0 || index >= count || seen.has(index)) return
    seen.add(index)
    decisions[index] = applyCollectModeSafety(
      {
        status,
        reasonType: LLM_LIST_REASON_TYPES.includes(normalized.reasonType)
          ? normalized.reasonType
          : 'other',
        matchScore: normalizeMatchScore(normalized.score),
        explain: normalizeExplain(normalized.explain),
        reason: typeof normalized.reason === 'string' ? normalized.reason : '',
        shouldMarkNotSuit: status === 'mismatch' && normalized.shouldMarkNotSuit === true
      },
      isCollectMode
    )
  }

  for (const entry of Array.isArray(payload.match) ? payload.match : []) take(entry, 'match')
  for (const entry of Array.isArray(payload.mismatch) ? payload.mismatch : []) take(entry, 'mismatch')
  return decisions
}

export function normalizeDetailDecision(payload, { isCollectMode = false } = {}) {
  const base = {
    status: 'unknown',
    reasonType: 'other',
    matchScore: -1,
    explain: '',
    reason: '',
    shouldMarkNotSuit: false
  }
  if (!payload || typeof payload !== 'object') return base
  if (payload.match === true) {
    return {
      status: 'match',
      reasonType: 'other',
      matchScore: normalizeMatchScore(payload.score),
      explain: normalizeExplain(payload.explain),
      reason: typeof payload.reason === 'string' ? payload.reason : '',
      shouldMarkNotSuit: false
    }
  }
  if (payload.match === false) {
    return applyCollectModeSafety(
      {
        status: 'mismatch',
        reasonType: LLM_DETAIL_REASON_TYPES.includes(payload.reasonType)
          ? payload.reasonType
          : 'other',
        matchScore: normalizeMatchScore(payload.score),
        explain: normalizeExplain(payload.explain),
        reason: typeof payload.reason === 'string' ? payload.reason : '',
        shouldMarkNotSuit: payload.shouldMarkNotSuit === true
      },
      isCollectMode
    )
  }
  return base
}

export function pickJobFilterMaxTokens(config = {}) {
  const configured = Number(config?.explanationMaxTokens ?? config?.maxTokens)
  const value = Number.isFinite(configured) && configured > 0 ? configured : DEFAULT_JOB_FILTER_MAX_TOKENS
  return Math.max(4096, value)
}

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

function assertListPayloadShape(payload) {
  const hasDecisionBucket = ['match', 'mismatch', 'unknown'].some((key) =>
    Array.isArray(payload?.[key])
  )
  if (!hasDecisionBucket) {
    throw new Error(
      '列表判定结果缺少 match/mismatch/unknown 数组（模型输出可能被截断）：请减少「每次分析职位数」或调大最大输出 token'
    )
  }
}

export async function requestLlmJsonWithRetry({
  llmConfig,
  messages,
  retries = 2,
  retryDelayMs = 500,
  request = completes,
  logger = console,
  validate
}) {
  let lastError
  let sawTruncation = false
  for (let attempt = 0; attempt <= retries; attempt += 1) {
    try {
      const completion = await request(llmConfig, messages, {
        maxTokens: pickJobFilterMaxTokens(llmConfig),
        temperature: 0.1
      })
      if (completion?.choices?.[0]?.finish_reason === 'length') {
        sawTruncation = true
        throw new Error(
          '模型输出被截断（达到最大 token 上限）：请在设置中调大最大输出 token，或减少每批分析职位数'
        )
      }
      const content = completion?.choices?.[0]?.message?.content
      const payload = parseLlmJson(content)
      validate?.(payload)
      return {
        payload,
        rawContent: typeof content === 'string' ? content : '',
        thinkingContent: extractReasoningContent(completion)
      }
    } catch (err) {
      lastError = err
      logger.error?.(
        `[llm-job-filter] 第 ${attempt + 1}/${retries + 1} 次请求失败：${err?.message ?? err}`
      )
      if (attempt < retries) await wait(retryDelayMs * (attempt + 1))
    }
  }
  throw new LlmJobFilterError(
    `AI 职位筛选请求失败（已尝试 ${retries + 1} 次）：${lastError?.message ?? lastError}`,
    { cause: lastError, truncated: sawTruncation }
  )
}

export async function classifyJobListWithLlm({
  llmConfig,
  prompt,
  jobs,
  resumeMarkdown = '',
  isCollectMode = false,
  request = completes,
  retries = 2,
  retryDelayMs = 500,
  logger = console,
  onResponse
}) {
  const { payload, rawContent, thinkingContent } = await requestLlmJsonWithRetry({
    llmConfig,
    messages: buildListFilterMessages({ prompt, jobs, resumeMarkdown }),
    request,
    retries,
    retryDelayMs,
    logger,
    validate: assertListPayloadShape
  })
  const decisions = normalizeListDecision(payload, jobs.length, { isCollectMode }).map((decision) => ({
    ...decision,
    thinkingContent
  }))
  try {
    onResponse?.({ payload, rawContent, thinkingContent, decisions })
  } catch {
    // ignore logger errors
  }
  return decisions
}

export async function classifyJobDetailWithLlm({
  llmConfig,
  prompt,
  job,
  resumeMarkdown = '',
  isCollectMode = false,
  request = completes,
  retries = 2,
  retryDelayMs = 500,
  logger = console
}) {
  const { payload, thinkingContent } = await requestLlmJsonWithRetry({
    llmConfig,
    messages: buildDetailFilterMessages({ prompt, job, resumeMarkdown }),
    request,
    retries,
    retryDelayMs,
    logger
  })
  return { ...normalizeDetailDecision(payload, { isCollectMode }), thinkingContent }
}
