/**
 * 轻量 5 步首次引导（OOBE）状态归一化与触发判定（纯函数，前后端/测试共用）。
 */

export const OOBE_STATE_FILE = 'oobe-state.json'

export const OOBE_STEPS = Object.freeze([
  { id: 'welcome', title: '欢迎使用' },
  { id: 'browser', title: '配置浏览器' },
  { id: 'login', title: '登录 BOSS' },
  { id: 'goal', title: '首轮目标' },
  { id: 'done', title: '准备就绪' }
])

export function normalizeOobeState(raw) {
  const source = raw && typeof raw === 'object' ? raw : {}
  const preferredMode = source.preferredMode === 'chat' ? 'chat' : source.preferredMode === 'collect' ? 'collect' : null
  return {
    completed: source.completed === true,
    skipped: source.skipped === true,
    completedAt: typeof source.completedAt === 'number' && Number.isFinite(source.completedAt) ? source.completedAt : 0,
    preferredMode
  }
}

/**
 * 仅对真正的冷启动新用户自动打开 OOBE：
 * - 已完成或已跳过 → 不再弹出
 * - 已有保存的工作区状态 / 模板 / 老配置 → 不打扰老用户，绝不覆盖已有模板
 * - 已完成浏览器与登录配置 → 不打扰
 * - 自动化烟雾测试环境 → 不阻塞
 */
export function shouldAutoOpenOobe({
  oobeState,
  hasSavedWorkspace = false,
  hasExistingTemplates = false,
  hasBrowser = false,
  hasLogin = false,
  isSmokeEnv = false
} = {}) {
  if (isSmokeEnv) return false
  const state = normalizeOobeState(oobeState)
  if (state.completed || state.skipped) return false
  if (hasSavedWorkspace || hasExistingTemplates) return false
  if (hasBrowser && hasLogin) return false
  return true
}

/**
 * 非破坏性地将 OOBE 第 4 步填写的首轮目标合并进当前草稿：
 * - 绝不触碰已保存模板（templates）
 * - 仅在目标字段当前为空或用户显式输入新词时追加去重，不覆盖已有设置
 */
export function mergeOobeGoalIntoDraft(draft, goal = {}) {
  if (!draft || typeof draft !== 'object') return false
  let mutated = false

  if (goal.runMode === 'collect' || goal.runMode === 'chat') {
    if (draft.runMode !== goal.runMode) {
      draft.runMode = goal.runMode
      mutated = true
    }
  }

  const incomingTitles = Array.isArray(goal.titles)
    ? goal.titles.map((v) => String(v ?? '').trim()).filter(Boolean)
    : []
  if (incomingTitles.length) {
    const existing = Array.isArray(draft.titles) ? draft.titles : []
    const seen = new Set(existing.map((v) => String(v).trim().toLowerCase()))
    const merged = [...existing]
    for (const item of incomingTitles) {
      if (!seen.has(item.toLowerCase())) {
        seen.add(item.toLowerCase())
        merged.push(item)
        mutated = true
      }
    }
    draft.titles = merged
  }

  const incomingCities = Array.isArray(goal.cities)
    ? goal.cities.map((v) => String(v ?? '').trim()).filter(Boolean)
    : []
  if (incomingCities.length) {
    const existing = Array.isArray(draft.cities) ? draft.cities : []
    const seen = new Set(existing.map((v) => String(v).trim().toLowerCase()))
    const merged = [...existing]
    for (const item of incomingCities) {
      if (!seen.has(item.toLowerCase())) {
        seen.add(item.toLowerCase())
        merged.push(item)
        mutated = true
      }
    }
    draft.cities = merged
  }

  return mutated
}
