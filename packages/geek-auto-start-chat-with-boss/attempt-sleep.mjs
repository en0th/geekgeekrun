import { setTimeout } from 'node:timers/promises'

let controller
export function beginBrowserAttempt() { controller = new AbortController() }
export function abortBrowserAttempt() { controller?.abort() }
// Closing an old attempt cancels its waits, including a long timed rest.
// An optional extraSignal wakes a rest wait early without aborting the browser attempt.
export async function sleep(ms, extraSignal) {
  const attemptSignal = controller?.signal
  if (attemptSignal?.aborted) throw new Error('AUTO_CHAT_ATTEMPT_CLOSED')
  if (extraSignal?.aborted) return
  const signal = attemptSignal && extraSignal
    ? AbortSignal.any([attemptSignal, extraSignal])
    : attemptSignal || extraSignal
  try {
    await setTimeout(ms, undefined, signal ? { signal } : undefined)
  } catch (error) {
    if (error.name === 'AbortError') {
      if (attemptSignal?.aborted) throw new Error('AUTO_CHAT_ATTEMPT_CLOSED')
      if (extraSignal?.aborted) return
      throw new Error('AUTO_CHAT_ATTEMPT_CLOSED')
    }
    throw error
  }
}
export function sleepWithRandomDelay(base) { return sleep(base + Math.random() * 1000) }
