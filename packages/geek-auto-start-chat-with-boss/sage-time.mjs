import { readRunConfigFile as readConfigFile } from './runtime-file-utils.mjs'
import { sleep } from './attempt-sleep.mjs'
import { createTimedRest } from './timed-rest.mjs'
const timedSettings = readConfigFile('boss.json').autoChatTimedRest
let timedHooks
const timedRest = timedSettings ? createTimedRest({ ...timedSettings, sleep,
  onEnter: data => timedHooks?.sageTimeEnter?.promise(data), onExit: data => timedHooks?.sageTimeExit?.promise(data) }) : null
let {
  isSageTimeEnabled,
  sageTimeOpTimes,
  sageTimePauseMinute,
} = readConfigFile('boss.json')
isSageTimeEnabled = isSageTimeEnabled ?? true
sageTimeOpTimes =
  isNaN(parseInt(sageTimeOpTimes)) ||
  parseInt(sageTimeOpTimes) < 1
    ? 100
    : parseInt(sageTimeOpTimes)
sageTimePauseMinute =
  isNaN(parseFloat(sageTimePauseMinute)) ||
  parseFloat(sageTimePauseMinute) < 0
    ? 15
    : parseFloat(sageTimePauseMinute)
if (parseFloat(sageTimePauseMinute) === 0) {
  isSageTimeEnabled = false
}

let totalEnabledTimes = 0
let recordedOpCount = 0
let legacyRestWake = null

export function skipCurrentRest() {
  if (timedRest) return timedRest.skip()
  if (legacyRestWake) {
    legacyRestWake()
    return true
  }
  return false
}

export const waitForSageTimeOrJustContinue = async ({
  tag,
  hooks,
} = {}) => {
  if (timedRest) { timedHooks = hooks; await timedRest(); return }
  if (!isSageTimeEnabled) {
    return
  }
  const tagText = tag ? ` ${tag}` : ''
  if (recordedOpCount > sageTimeOpTimes) {
    totalEnabledTimes++
    const startedAt = Date.now()
    const durationMs = sageTimePauseMinute * 60 * 1000
    const restController = new AbortController()
    let skipped = false
    const wakePromise = new Promise((resolve) => {
      legacyRestWake = () => {
        skipped = true
        restController.abort()
        resolve()
      }
    })
    console.log(`[SageTime${tagText}] 请求已达限制，开启；当前记录次数 ${recordedOpCount}；第 ${totalEnabledTimes} 次开启`)
    try {
      await hooks?.sageTimeEnter?.promise({
        tag,
        totalEnabledTimes,
        recordedOpCount,
        startedAt,
        until: startedAt + durationMs,
        minutes: sageTimePauseMinute,
        durationMs,
      })
      if (!skipped) {
        const sleepPromise = Promise.resolve(sleep(durationMs, restController.signal))
        sleepPromise.catch(() => {})
        await Promise.race([sleepPromise, wakePromise])
      }
      console.log(`[SageTime${tagText}] 请求限制已解除，关闭；当前记录次数 ${recordedOpCount}；第 ${totalEnabledTimes} 次关闭`)
      await hooks?.sageTimeExit?.promise({
        tag,
        totalEnabledTimes,
        recordedOpCount,
        skipped,
      })
      recordedOpCount = 0
    } finally {
      legacyRestWake = null
    }
  }
  else {
    console.log(`[SageTime${tagText}] 请求未达限制；当前记录次数 ${recordedOpCount}；已开启过 ${totalEnabledTimes} 次`)
    recordedOpCount++
  }
}
