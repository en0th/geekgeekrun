import { createHash } from 'node:crypto'
import { LLM_FILTER_PROMPT_VERSION } from './llm-job-filter.mjs'

/**
 * AI 职位匹配内容寻址 LRU 缓存键与内存/持久双层缓存辅助（纯 ESM，零 NestJS 依赖）。
 * 阶段 + 系统提示词版本 + 接口源 + 模型 + 用户 Prompt + 简历摘要 + 职位可见字段任一变化均自动失效。
 */

const DETAIL_DESCRIPTION_LIMIT = 4000
const DECISION_FIELDS = [
  'status',
  'reasonType',
  'matchScore',
  'explain',
  'reason',
  'shouldMarkNotSuit'
]

export function sha256Hex(value) {
  return createHash('sha256').update(String(value ?? '')).digest('hex')
}

function stableStringify(value) {
  if (value === null || typeof value !== 'object') return JSON.stringify(value)
  if (Array.isArray(value)) return `[${value.map(stableStringify).join(',')}]`
  const keys = Object.keys(value).sort()
  return `{${keys.map((key) => `${JSON.stringify(key)}:${stableStringify(value[key])}`).join(',')}}`
}

function normalizeText(value) {
  return typeof value === 'string' ? value.trim() : ''
}

function providerOriginOf(url) {
  const raw = normalizeText(url)
  if (!raw) return ''
  try {
    return new URL(raw).origin
  } catch {
    return ''
  }
}

export function computeVerificationPromptHash(prompt) {
  return sha256Hex(normalizeText(prompt))
}

export function buildListVerificationJobSnapshot(job = {}) {
  return {
    id: job.encryptJobId ?? job.encryptId ?? '',
    company: job.brandName ?? job.companyName ?? '',
    jobName: job.jobName ?? job.positionName ?? '',
    experience: job.jobExperience ?? job.experienceName ?? '',
    degree: job.degreeName ?? job.degree ?? '',
    salary: job.salaryDesc ?? job.salary ?? '',
    city: job.cityName ?? job.city ?? ''
  }
}

export function buildDetailVerificationJobSnapshot(job = {}) {
  const description = typeof job.postDescription === 'string' ? job.postDescription : ''
  return {
    company: job.company ?? job.brandName ?? '',
    jobName: job.jobName ?? '',
    positionName: job.positionName ?? '',
    postDescription: description.slice(0, DETAIL_DESCRIPTION_LIMIT),
    activeTimeDesc: job.activeTimeDesc ?? '',
    experience: job.experience ?? job.experienceName ?? '',
    degree: job.degree ?? job.degreeName ?? '',
    salary: job.salary ?? job.salaryDesc ?? '',
    city: job.city ?? job.cityName ?? ''
  }
}

export function sanitizeVerificationDecision(decision = {}) {
  const result = {}
  for (const field of DECISION_FIELDS) {
    if (field in decision) result[field] = decision[field]
  }
  return result
}

export function buildVerificationCacheEntry({
  stage,
  llmConfig,
  prompt,
  encryptJobId,
  jobSnapshot,
  resumeHash = '',
  decision
}) {
  const model = normalizeText(llmConfig?.model)
  const origin = providerOriginOf(llmConfig?.providerCompleteApiUrl ?? llmConfig?.baseURL)
  const promptHash = computeVerificationPromptHash(prompt)
  const jobHash = sha256Hex(stableStringify(jobSnapshot))
  const resumeIdentity = normalizeText(resumeHash)
  const cacheKey = sha256Hex(
    [
      stage,
      `filter-prompt-v${LLM_FILTER_PROMPT_VERSION}`,
      origin,
      model,
      normalizeText(prompt),
      resumeIdentity,
      stableStringify(jobSnapshot)
    ].join('\n')
  )
  return {
    cacheKey,
    stage,
    promptHash,
    model,
    encryptJobId: encryptJobId ?? '',
    jobHash,
    decision: sanitizeVerificationDecision(decision)
  }
}

/** 轻量内存 LRU 缓存（供单元测试或无持久存储时使用）。 */
export function createMemoryAiFilterLruCache({ maxEntries = 2000 } = {}) {
  const store = new Map()
  return {
    async getMany(entries) {
      const hits = new Map()
      for (const item of entries ?? []) {
        const key = typeof item === 'string' ? item : item?.cacheKey
        if (!key || !store.has(key)) continue
        const val = store.get(key)
        store.delete(key)
        store.set(key, val)
        hits.set(key, sanitizeVerificationDecision(val))
      }
      return hits
    },
    async putMany(entries) {
      for (const entry of entries ?? []) {
        if (!entry?.cacheKey) continue
        store.delete(entry.cacheKey)
        store.set(entry.cacheKey, sanitizeVerificationDecision(entry.decision))
        while (store.size > maxEntries) {
          const oldest = store.keys().next().value
          store.delete(oldest)
        }
      }
    },
    size: () => store.size
  }
}
