import { activeDescList } from './constant.mjs'

/**
 * BOSS 活跃度判定（含空值与未知新文案兜底）。
 *
 * `activeDescList` 下标 1 = 半年前活跃 … 13 = 刚刚活跃（下标 0 为占位空串）。
 * 当页面未返回活跃度（`null`/`undefined`/空串）或 BOSS 上线枚举外的新文案时，
 * 一律按最不活跃档位处理，避免异常跳过判定而误投递；对非空未知文案触发告警回调。
 */
export const LEAST_ACTIVE_INDEX = 1

/**
 * @param {unknown} activeTimeDesc
 * @returns {{ index: number, recognized: boolean, missing: boolean }}
 */
export function resolveActiveIndex(activeTimeDesc) {
  if (
    activeTimeDesc === null ||
    activeTimeDesc === undefined ||
    typeof activeTimeDesc !== 'string' ||
    activeTimeDesc.trim() === ''
  ) {
    return { index: LEAST_ACTIVE_INDEX, recognized: false, missing: true }
  }
  const index = activeDescList.indexOf(activeTimeDesc)
  if (index <= 0) {
    return { index: LEAST_ACTIVE_INDEX, recognized: false, missing: false }
  }
  return { index, recognized: true, missing: false }
}

/**
 * @param {unknown} activeTimeDesc
 * @param {number} markAsNotActiveSelectedTimeRange `<= 0` 表示关闭活跃度筛选
 * @param {{ onUnknownDesc?: (desc: string) => void }} [hooks]
 * @returns {boolean}
 */
export function isBossNotActive(activeTimeDesc, markAsNotActiveSelectedTimeRange, hooks = {}) {
  if (!(markAsNotActiveSelectedTimeRange > 0)) {
    return false
  }
  const { index, recognized, missing } = resolveActiveIndex(activeTimeDesc)
  if (!recognized && !missing) {
    hooks.onUnknownDesc?.(String(activeTimeDesc))
  }
  return index <= markAsNotActiveSelectedTimeRange
}
