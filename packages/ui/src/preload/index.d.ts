import { ElectronAPI } from '@electron-toolkit/preload'

declare global {
  interface Window {
    electron: ElectronAPI
    api: {
      nativeGlass: boolean
      modalChild: {
        focus: () => Promise<boolean>
        onParentInputBlocked: (listener: (blocked: boolean) => void) => () => void
      }
    }
  }
  declare const electron: Window['electron']
  declare const api: Window['api']
}
