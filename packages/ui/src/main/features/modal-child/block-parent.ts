import type { BrowserWindow, BrowserWindowConstructorOptions } from 'electron'

export const PARENT_INPUT_BLOCKED_CHANNEL = 'modal-child:parent-input-blocked'
export const FOCUS_MODAL_CHILD_CHANNEL = 'modal-child:focus-active'

export interface ModalBlockWebContents {
  isDestroyed(): boolean
  isLoading(): boolean
  send(channel: string, value: boolean): void
  once(event: 'did-finish-load', listener: () => void): unknown
}

export interface ModalBlockWindow {
  isDestroyed(): boolean
  isFocusable(): boolean
  setFocusable(focusable: boolean): void
  show(): void
  focus(): void
  on(event: 'focus', listener: () => void): unknown
  off(event: 'focus', listener: () => void): unknown
  once(event: 'closed', listener: () => void): unknown
  webContents: ModalBlockWebContents
}

const activeChildStack: ModalBlockWindow[] = []

function pruneDestroyedChildren(): void {
  for (let i = activeChildStack.length - 1; i >= 0; i -= 1) {
    if (activeChildStack[i].isDestroyed()) {
      activeChildStack.splice(i, 1)
    }
  }
}

/** 聚焦当前打开的顶层模态子窗口；没有打开时返回 false。 */
export function focusActiveModalChildWindow(): boolean {
  pruneDestroyedChildren()
  const active = activeChildStack[activeChildStack.length - 1]
  if (!active) return false
  active.show()
  active.focus()
  return true
}

/**
 * macOS 上把 `modal: true` 转为非 Sheet 独立窗口（保留标题栏与红绿灯），
 * 并配合 `attachModalChild` / `blockParentForModalChild` 模拟模态阻塞。
 */
export function modalChildWindowOptions(
  opt?: BrowserWindowConstructorOptions,
  platform: NodeJS.Platform = process.platform
): BrowserWindowConstructorOptions {
  if (!opt) return {}
  if (platform === 'darwin' && opt.modal && opt.parent) {
    return { ...opt, modal: false }
  }
  return { ...opt }
}

/**
 * macOS 非 modal 子窗口模拟模态阻塞：
 * 父窗口保持接收鼠标事件，但不进入可聚焦状态；父窗口渲染层铺一层透明遮罩，
 * 点击遮罩时把焦点交还子窗口。返回清理函数，关闭子窗口时恢复父窗口并移除遮罩。
 */
export function blockParentForModalChild(
  parent: ModalBlockWindow,
  child: ModalBlockWindow
): () => void {
  activeChildStack.push(child)
  const parentWasFocusable = parent.isFocusable()
  parent.setFocusable(false)

  let blocked = true
  let released = false
  const notify = (value: boolean) => {
    blocked = value
    if (parent.isDestroyed() || parent.webContents.isDestroyed()) return
    parent.webContents.send(PARENT_INPUT_BLOCKED_CHANNEL, value)
  }
  if (parent.webContents.isLoading()) {
    parent.webContents.once('did-finish-load', () => notify(blocked))
  } else {
    notify(true)
  }

  const onParentFocus = () => {
    if (!child.isDestroyed()) child.focus()
  }
  parent.on('focus', onParentFocus)

  return () => {
    if (released) return
    released = true
    parent.off('focus', onParentFocus)
    if (!parent.isDestroyed()) {
      if (parentWasFocusable) parent.setFocusable(true)
      notify(false)
    }
    const idx = activeChildStack.lastIndexOf(child)
    if (idx >= 0) activeChildStack.splice(idx, 1)
  }
}

/**
 * 若在 macOS 上以 `modal: true` 打开了带 `parent` 的子窗口，则挂接模拟模态并在 `closed` 时自动释放。
 */
export function attachModalChild(
  opt: Pick<BrowserWindowConstructorOptions, 'parent' | 'modal'> | undefined,
  child: BrowserWindow | ModalBlockWindow,
  platform: NodeJS.Platform = process.platform
): (() => void) | null {
  if (platform !== 'darwin' || !opt?.modal || !opt.parent) return null
  const parent = opt.parent as unknown as ModalBlockWindow
  if (parent.isDestroyed()) return null
  const unblock = blockParentForModalChild(parent, child as unknown as ModalBlockWindow)
  child.once('closed', unblock)
  return unblock
}
