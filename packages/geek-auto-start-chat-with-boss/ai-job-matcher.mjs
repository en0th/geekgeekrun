import {
  classifyJobListWithLlm,
  classifyJobDetailWithLlm,
  applyCollectModeSafety,
  pickUsableLlmConfig
} from './llm-job-filter.mjs'
import {
  buildVerificationCacheEntry,
  buildListVerificationJobSnapshot,
  buildDetailVerificationJobSnapshot,
  createMemoryAiFilterLruCache,
  sha256Hex
} from './ai-filter-verification-cache.mjs'
import { formatResumesForLlm } from './resume-markdown.mjs'

/**
 * 两阶段 AI 职位匹配协调器（列表批量粗筛 + 详情精审 + LRU 内容寻址缓存 + Collect-Only 安全边界）。
 * 纯 ESM，无 Puppeteer/Electron 硬依赖，可直接挂接在 worker 或离线单元测试中。
 */
export function createTwoStageAiJobMatcher({
  llmConfig,
  llmConfigList,
  prompt = '',
  resumes = [],
  useResume = false,
  isCollectMode = false,
  cache = createMemoryAiFilterLruCache(),
  request,
  retries = 2,
  retryDelayMs = 500,
  onMatchEvaluated,
  logger = console
} = {}) {
  const effectiveConfig = llmConfig ?? pickUsableLlmConfig(llmConfigList)
  const trimmedPrompt = typeof prompt === 'string' ? prompt.trim() : ''
  const resumeMarkdown = useResume ? formatResumesForLlm(resumes) : ''
  const resumeHash = resumeMarkdown ? sha256Hex(resumeMarkdown) : ''
  const enabled = Boolean(effectiveConfig && trimmedPrompt)

  async function evaluateListBatch(jobs = []) {
    if (!enabled || !jobs.length) {
      return jobs.map(() => ({
        status: 'match',
        reasonType: 'other',
        matchScore: -1,
        explain: '',
        reason: '',
        shouldMarkNotSuit: false,
        cacheHit: false
      }))
    }

    const candidates = jobs.map((job) =>
      buildVerificationCacheEntry({
        stage: 'list',
        llmConfig: effectiveConfig,
        prompt: trimmedPrompt,
        encryptJobId: job?.encryptJobId ?? job?.encryptId ?? '',
        jobSnapshot: buildListVerificationJobSnapshot(job),
        resumeHash
      })
    )
    const cachedMap = (await cache?.getMany?.(candidates)) ?? new Map()
    const results = new Array(jobs.length)
    const uncachedIndices = []
    const uncachedJobs = []

    for (let i = 0; i < jobs.length; i += 1) {
      const hit = cachedMap.get(candidates[i].cacheKey)
      if (hit) {
        results[i] = { ...applyCollectModeSafety(hit, isCollectMode), cacheHit: true }
      } else {
        uncachedIndices.push(i)
        uncachedJobs.push(jobs[i])
      }
    }

    if (uncachedJobs.length) {
      const fresh = await classifyJobListWithLlm({
        llmConfig: effectiveConfig,
        prompt: trimmedPrompt,
        jobs: uncachedJobs,
        resumeMarkdown,
        isCollectMode,
        request,
        retries,
        retryDelayMs,
        logger
      })
      const toCache = []
      for (let k = 0; k < uncachedJobs.length; k += 1) {
        const origIndex = uncachedIndices[k]
        const decision = applyCollectModeSafety(fresh[k], isCollectMode)
        results[origIndex] = { ...decision, cacheHit: false }
        toCache.push({ ...candidates[origIndex], decision })
        if (candidates[origIndex].encryptJobId) {
          await onMatchEvaluated?.({
            encryptJobId: candidates[origIndex].encryptJobId,
            stage: 'list',
            status: decision.status,
            matchScore: decision.matchScore,
            explain: decision.explain,
            reason: decision.reason,
            thinkingContent: decision.thinkingContent ?? null,
            model: effectiveConfig.model
          })
        }
      }
      await cache?.putMany?.(toCache)
    }

    return results
  }

  async function evaluateJobDetail(job) {
    if (!enabled || !job) {
      return {
        status: 'match',
        reasonType: 'other',
        matchScore: -1,
        explain: '',
        reason: '',
        shouldMarkNotSuit: false,
        cacheHit: false
      }
    }

    const encryptJobId = job.encryptJobId ?? job.encryptId ?? ''
    const entry = buildVerificationCacheEntry({
      stage: 'detail',
      llmConfig: effectiveConfig,
      prompt: trimmedPrompt,
      encryptJobId,
      jobSnapshot: buildDetailVerificationJobSnapshot(job),
      resumeHash
    })
    const cachedMap = (await cache?.getMany?.([entry])) ?? new Map()
    const hit = cachedMap.get(entry.cacheKey)
    if (hit) {
      return { ...applyCollectModeSafety(hit, isCollectMode), cacheHit: true }
    }

    const raw = await classifyJobDetailWithLlm({
      llmConfig: effectiveConfig,
      prompt: trimmedPrompt,
      job,
      resumeMarkdown,
      isCollectMode,
      request,
      retries,
      retryDelayMs,
      logger
    })
    const decision = applyCollectModeSafety(raw, isCollectMode)
    await cache?.putMany?.([{ ...entry, decision }])
    if (encryptJobId) {
      await onMatchEvaluated?.({
        encryptJobId,
        stage: 'detail',
        status: decision.status,
        matchScore: decision.matchScore,
        explain: decision.explain,
        reason: decision.reason,
        thinkingContent: decision.thinkingContent ?? null,
        model: effectiveConfig.model
      })
    }
    return { ...decision, cacheHit: false }
  }

  return {
    enabled,
    isCollectMode,
    resumeHash,
    evaluateListBatch,
    evaluateJobDetail
  }
}
