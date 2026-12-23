import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { EventEmitter } from 'node:events'
import { parseAiMessage } from '../src/common/model-config.mjs'

const {
  PARENT_INPUT_BLOCKED_CHANNEL,
  blockParentForModalChild,
  focusActiveModalChildWindow,
  modalChildWindowOptions,
  attachModalChild
} = await import('../src/main/features/modal-child/block-parent.ts')

const {
  HEADLESS_MODES,
  isHeadlessMode,
  parseModeFromArgv,
  applyDockPolicy
} = await import('../src/main/utils/dock-visibility.ts')

const {
  isUninstallRequested,
  normalizeExecutablePath,
  runUninstallPreProcess
} = await import('../src/main/features/uninstall-pre-process.ts')

function makeMockWindow({ focusable = true, loading = false } = {}) {
  const ee = new EventEmitter()
  const wcEe = new EventEmitter()
  let destroyed = false
  let isFocus = focusable
  const sent = []
  let shown = 0
  let focused = 0
  return {
    ee,
    wcEe,
    sent,
    get shown() { return shown },
    get focused() { return focused },
    destroy() { destroyed = true; ee.emit('closed') },
    isDestroyed: () => destroyed,
    isFocusable: () => isFocus,
    setFocusable: (v) => { isFocus = v },
    show: () => { shown += 1 },
    focus: () => { focused += 1 },
    on: (ev, fn) => ee.on(ev, fn),
    off: (ev, fn) => ee.off(ev, fn),
    once: (ev, fn) => ee.once(ev, fn),
    webContents: {
      isDestroyed: () => destroyed,
      isLoading: () => loading,
      send: (ch, val) => sent.push([ch, val]),
      once: (ev, fn) => wcEe.once(ev, fn)
    }
  }
}

test('modalChildWindowOptions strips macOS sheet modal only on darwin when parent is set', () => {
  const parent = makeMockWindow()
  assert.equal(modalChildWindowOptions({ parent, modal: true, show: true }, 'darwin').modal, false)
  assert.equal(modalChildWindowOptions({ parent, modal: true, show: true }, 'win32').modal, true)
  assert.equal(modalChildWindowOptions({ modal: true }, 'darwin').modal, true)
})

test('blockParentForModalChild and attachModalChild manage focus transfer, nested stack and cleanup', () => {
  const parent = makeMockWindow({ focusable: true })
  const child1 = makeMockWindow()
  const child2 = makeMockWindow()

  const unblock1 = attachModalChild({ parent, modal: true }, child1, 'darwin')
  assert.ok(typeof unblock1 === 'function')
  assert.equal(parent.isFocusable(), false)
  assert.deepEqual(parent.sent, [[PARENT_INPUT_BLOCKED_CHANNEL, true]])

  parent.ee.emit('focus')
  assert.equal(child1.focused, 1)

  assert.equal(focusActiveModalChildWindow(), true)
  assert.equal(child1.shown, 1)
  assert.equal(child1.focused, 2)

  // Nested modal child takes top of focus stack
  const unblock2 = blockParentForModalChild(child1, child2)
  assert.equal(focusActiveModalChildWindow(), true)
  assert.equal(child2.shown, 1)

  unblock2()
  assert.equal(focusActiveModalChildWindow(), true)
  assert.equal(child1.shown, 2)

  // Closing child1 releases parent automatically
  child1.destroy()
  assert.equal(parent.isFocusable(), true)
  assert.deepEqual(parent.sent.at(-1), [PARENT_INPUT_BLOCKED_CHANNEL, false])
  assert.equal(focusActiveModalChildWindow(), false)
})

test('applyDockPolicy hides Dock for headless modes on darwin, shows on window creation, and re-hides when empty', () => {
  assert.equal(isHeadlessMode(null), false)
  assert.equal(isHeadlessMode('launchDaemon'), true)
  assert.equal(isHeadlessMode('geekAutoStartWithBossMain'), true)
  assert.ok(HEADLESS_MODES.has('readNoReplyAutoReminderMain'))
  assert.equal(parseModeFromArgv(['GeekGeekRun', '--mode=launchDaemon'], false), 'launchDaemon')
  assert.equal(parseModeFromArgv(['electron', 'out/main/index.js', '--mode=launchDaemon'], true), 'launchDaemon')

  const ee = new EventEmitter()
  let hides = 0
  let shows = 0
  let openCount = 0
  const mockApp = {
    dock: {
      hide: () => { hides += 1 },
      show: () => { shows += 1 }
    },
    on: (ev, fn) => ee.on(ev, fn)
  }

  assert.equal(applyDockPolicy({ app: mockApp, argv: ['GeekGeekRun'], countWindows: () => 0, platform: 'darwin', isDev: false }), false)
  assert.equal(applyDockPolicy({ app: mockApp, argv: ['GeekGeekRun', '--mode=launchDaemon'], countWindows: () => 0, platform: 'win32', isDev: false }), false)
  assert.equal(hides, 0)

  assert.equal(applyDockPolicy({
    app: mockApp,
    argv: ['GeekGeekRun', '--mode=launchDaemon'],
    countWindows: () => openCount,
    platform: 'darwin',
    isDev: false
  }), true)
  assert.equal(hides, 1)

  const win = new EventEmitter()
  openCount = 1
  ee.emit('browser-window-created', {}, win)
  assert.equal(shows, 1)

  openCount = 0
  win.emit('closed')
  assert.equal(hides, 2)
})

test('main/index.ts imports hide-dock-if-headless before any heavy module', () => {
  const mainEntry = fs.readFileSync(new URL('../src/main/index.ts', import.meta.url), 'utf8')
  const firstNonCommentLine = mainEntry
    .split(/\r?\n/)
    .map((l) => l.trim())
    .find((l) => l && !l.startsWith('//'))
  assert.equal(firstNonCommentLine, "import './utils/hide-dock-if-headless'")
})

test('uninstall pre-process filters strictly by executablePath, never kills self or sibling copy', async () => {
  assert.equal(isUninstallRequested(['geekgeekrun.exe', '--uninstall'], false), true)
  assert.equal(isUninstallRequested(['geekgeekrun.exe'], false), false)
  assert.equal(
    normalizeExecutablePath('\\\\?\\C:/Program Files/GeekGeekRun/GeekGeekRun.exe\\'),
    'c:\\program files\\geekgeekrun\\geekgeekrun.exe'
  )

  const nonWinExits = []
  const nonWinCalls = []
  await runUninstallPreProcess({
    platform: 'darwin',
    runTaskkill: (args) => { nonWinCalls.push(args); return { status: 0 } },
    exit: (code) => nonWinExits.push(code),
    log: () => {}
  })
  assert.deepEqual(nonWinCalls, [])
  assert.deepEqual(nonWinExits, [0])

  const calls = []
  const exits = []
  const delays = []
  let listPass = 0
  await runUninstallPreProcess({
    platform: 'win32',
    executablePath: 'C:\\Users\\demo\\AppData\\Local\\Programs\\GeekGeekRun\\GeekGeekRun.exe',
    pid: 100,
    listProcesses: () => {
      listPass += 1
      if (listPass === 1) {
        return [
          { pid: 100, path: 'C:\\Users\\demo\\AppData\\Local\\Programs\\GeekGeekRun\\GeekGeekRun.exe' },
          { pid: 201, path: 'C:/Users/demo/AppData/Local/Programs/GeekGeekRun/geekgeekrun.exe' },
          { pid: 202, path: 'C:\\Users\\demo\\AppData\\Local\\Programs\\GeekGeekRun\\GeekGeekRun.exe' },
          { pid: 303, path: 'D:\\OtherCopy\\GeekGeekRun.exe' }
        ]
      }
      // PID 201 exited gracefully; PID 202 remains and must be force-killed
      return [
        { pid: 100, path: 'C:\\Users\\demo\\AppData\\Local\\Programs\\GeekGeekRun\\GeekGeekRun.exe' },
        { pid: 202, path: 'C:\\Users\\demo\\AppData\\Local\\Programs\\GeekGeekRun\\GeekGeekRun.exe' },
        { pid: 303, path: 'D:\\OtherCopy\\GeekGeekRun.exe' }
      ]
    },
    runTaskkill: (args) => { calls.push(args); return { status: 0 } },
    delay: async (ms) => { delays.push(ms) },
    exit: (code) => exits.push(code),
    log: () => {}
  })

  assert.deepEqual(calls, [
    ['/PID', '201'],
    ['/PID', '202'],
    ['/F', '/PID', '202']
  ])
  assert.deepEqual(delays, [5000])
  assert.deepEqual(exits, [0])
})

test('parseAiMessage parses prose-wrapped reasoning-model JSON via balanced-brace extractor', () => {
  assert.equal(
    parseAiMessage('思考完成，以下是建议回复：\n```json\n{"response":"您好，熟悉 {Node.js} 与 TypeScript。"}\n```\n希望有帮助'),
    '您好，熟悉 {Node.js} 与 TypeScript'
  )
})

test('BootstrapSplash exposes 3-phase startup recovery states without analytics', () => {
  const splash = fs.readFileSync(
    new URL('../src/renderer/src/page/BootstrapSplash/index.vue', import.meta.url),
    'utf8'
  )
  assert.match(splash, /data-testid="startup-loading"/)
  assert.match(splash, /data-testid="startup-error"/)
  assert.match(splash, /data-testid="startup-retry"/)
  assert.match(splash, /data-testid="startup-quit"/)
  assert.equal(/gtag|analytics/i.test(splash), false)
})
