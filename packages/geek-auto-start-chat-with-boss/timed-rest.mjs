// Continuous work and deliberate rest use a monotonic clock; no operation-count
// conversion and no dependence on the user's wall clock.
export function createTimedRest({ enabled = true, workMinutes = 30, restMinutes = 10,
  now = () => performance.now(), sleep, onEnter = async () => {}, onExit = async () => {} }) {
  let since = null
  let resting = false
  let activeWake = null
  let activeController = null

  async function checkpoint() {
    if (since === null) since = now()
    if (!enabled || resting || now() - since < workMinutes * 60000) return
    resting = true
    let skipped = false
    const restController = new AbortController()
    activeController = restController
    const wakePromise = new Promise((resolve) => {
      activeWake = () => {
        skipped = true
        restController.abort()
        resolve()
      }
    })
    try {
      const startedAt = Date.now()
      const durationMs = restMinutes * 60000
      await onEnter({ startedAt, until: startedAt + durationMs, minutes: restMinutes, durationMs })
      if (!skipped) {
        const sleepPromise = Promise.resolve(sleep(durationMs, restController.signal))
        // Prevent unhandled rejection if a custom sleep rejects after wakePromise wins.
        sleepPromise.catch(() => {})
        await Promise.race([sleepPromise, wakePromise])
      }
      since = now()
      await onExit({ skipped })
    } finally {
      resting = false
      if (activeController === restController) {
        activeController = null
        activeWake = null
      }
    }
  }

  checkpoint.skip = () => {
    if (!resting || !activeWake) return false
    activeWake()
    return true
  }
  checkpoint.isResting = () => resting
  return checkpoint
}
