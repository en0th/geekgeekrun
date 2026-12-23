/**
 * 任务存活判定与抗系统休眠漂移监督器。
 * 检测到系统休眠（本轮距上轮间隔超过 `scanIntervalMs * SUSPEND_DRIFT_FACTOR`）时
 * 不误杀任何任务，而是重置全部心跳基线。
 */
const HEARTBEAT_INTERVAL_MS = 15_000
const UNRESPONSIVE_THRESHOLD_MS = 60_000
const LIVENESS_SCAN_INTERVAL_MS = 20_000
const SUSPEND_DRIFT_FACTOR = 3

function scanLiveness({ now, lastScanAt, scanIntervalMs, tasks, thresholdMs }) {
  const elapsed = now - lastScanAt
  if (elapsed > scanIntervalMs * SUSPEND_DRIFT_FACTOR) {
    return { unresponsive: [], suspended: true }
  }
  return {
    unresponsive: (tasks || [])
      .filter((t) => now - t.lastHeartbeatAt > thresholdMs)
      .map((t) => t.workerId),
    suspended: false
  }
}

function startLivenessSupervisor({
  listTasks,
  onUnresponsive,
  onResumeFromSuspend,
  scanIntervalMs = LIVENESS_SCAN_INTERVAL_MS,
  thresholdMs = UNRESPONSIVE_THRESHOLD_MS,
  now = () => Date.now()
}) {
  let lastScanAt = now()

  function tick() {
    const current = now()
    const result = scanLiveness({
      now: current,
      lastScanAt,
      scanIntervalMs,
      tasks: listTasks(),
      thresholdMs
    })
    lastScanAt = current
    if (result.suspended) {
      onResumeFromSuspend?.(current)
    } else {
      for (const workerId of result.unresponsive) {
        onUnresponsive?.(workerId)
      }
    }
    return result
  }

  const timer = setInterval(tick, scanIntervalMs)
  timer.unref?.()

  return {
    tick,
    stop: () => clearInterval(timer)
  }
}

module.exports = {
  HEARTBEAT_INTERVAL_MS,
  UNRESPONSIVE_THRESHOLD_MS,
  LIVENESS_SCAN_INTERVAL_MS,
  SUSPEND_DRIFT_FACTOR,
  scanLiveness,
  startLivenessSupervisor
}
