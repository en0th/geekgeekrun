/**
 * 崩溃循环熔断器：
 * - 运行时长 >= 60s 视为健康，短命记录清零；
 * - 运行时长 < 60s 计入短命窗口；10 分钟内累计 >= 10 次即触发熔断停止自动重启。
 */
const SHORT_RUN_MS = 60_000
const BREAKER_WINDOW_MS = 10 * 60_000
const BREAKER_THRESHOLD = 10

function recordRunOutcome(recentShortRuns, exitAt, runDurationMs) {
  if (runDurationMs >= SHORT_RUN_MS) {
    return []
  }
  const windowStart = exitAt - BREAKER_WINDOW_MS
  const kept = (recentShortRuns || []).filter((t) => t > windowStart)
  kept.push(exitAt)
  return kept
}

function shouldTripRestartLimit(recentShortRuns, now) {
  const windowStart = now - BREAKER_WINDOW_MS
  let count = 0
  for (const t of recentShortRuns || []) {
    if (t > windowStart) count += 1
  }
  return count >= BREAKER_THRESHOLD
}

module.exports = {
  SHORT_RUN_MS,
  BREAKER_WINDOW_MS,
  BREAKER_THRESHOLD,
  recordRunOutcome,
  shouldTripRestartLimit
}
