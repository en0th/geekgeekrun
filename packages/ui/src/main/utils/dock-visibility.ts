import minimist from 'minimist'

/**
 * 所有无界面 / 后台 / CLI 入口的 `--mode` 列表。
 * 与 `main/index.ts` 的进程 profile 隔离和 macOS Dock 图标抑制共用同一份清单。
 */
export const HEADLESS_MODES = new Set([
  'geekAutoStartWithBossMain',
  'downloadDependenciesForInit',
  'launchBossZhipinLoginPageWithPreloadExtension',
  'launchBossSite',
  'readNoReplyAutoReminderMain',
  'jobStatusPollMain',
  'launchDaemon',
  'geekAutoStartWithBoss',
  'readNoReplyAutoReminder'
])

export function parseModeFromArgv(
  argv: string[],
  isDev = process.env.NODE_ENV === 'development'
): string | null {
  const parsed = minimist(isDev ? argv.slice(2) : argv.slice(1))
  const mode = parsed['mode']
  if (typeof mode === 'string' && mode.trim()) return mode.trim()
  return null
}

/** 该 mode 对应的进程是否没有界面。`null` = 没有 `--mode` = 设置主窗口 */
export function isHeadlessMode(mode: string | null): boolean {
  if (!mode) return false
  return HEADLESS_MODES.has(mode)
}

export interface DockWindow {
  once(event: 'closed', listener: () => void): unknown
}

export interface DockApp {
  dock?: {
    hide(): void
    show(): Promise<void> | void
  }
  on(
    event: 'browser-window-created',
    listener: (event: unknown, window: DockWindow) => void
  ): unknown
}

export interface ApplyDockPolicyOptions {
  app: DockApp
  argv: string[]
  /** 当前还开着几个窗口 */
  countWindows: () => number
  platform?: NodeJS.Platform
  isDev?: boolean
}

/**
 * 按进程类型处置 macOS Dock 图标：
 * 无界面进程启动时立即隐藏 Dock 图标；若其意外创建窗口则临时展示，窗口全部关闭后再隐藏。
 */
export function applyDockPolicy(options: ApplyDockPolicyOptions): boolean {
  const {
    app,
    argv,
    countWindows,
    platform = process.platform,
    isDev = process.env.NODE_ENV === 'development'
  } = options
  if (platform !== 'darwin') {
    return false
  }
  if (!isHeadlessMode(parseModeFromArgv(argv, isDev))) {
    return false
  }

  app.dock?.hide()

  app.on('browser-window-created', (_event, window) => {
    void Promise.resolve(app.dock?.show()).catch(() => {
      // 显示失败不影响窗口本身
    })
    window.once('closed', () => {
      if (countWindows() === 0) {
        app.dock?.hide()
      }
    })
  })
  return true
}
