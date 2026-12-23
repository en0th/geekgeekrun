import { contextBridge, ipcRenderer } from 'electron'
import { electronAPI } from '@electron-toolkit/preload'

const MODAL_PARENT_INPUT_BLOCKED_CHANNEL = 'modal-child:parent-input-blocked'
const MODAL_FOCUS_ACTIVE_CHANNEL = 'modal-child:focus-active'

// Custom APIs for renderer
const api = {
  // the window shows native glass (macOS vibrancy / Windows acrylic) through transparent areas
  nativeGlass: process.argv.includes('--ggr-native-glass'),
  modalChild: {
    focus: (): Promise<boolean> => ipcRenderer.invoke(MODAL_FOCUS_ACTIVE_CHANNEL),
    onParentInputBlocked: (listener: (blocked: boolean) => void): (() => void) => {
      const handler = (_event: Electron.IpcRendererEvent, blocked: boolean): void => {
        listener(Boolean(blocked))
      }
      ipcRenderer.on(MODAL_PARENT_INPUT_BLOCKED_CHANNEL, handler)
      return () => {
        ipcRenderer.removeListener(MODAL_PARENT_INPUT_BLOCKED_CHANNEL, handler)
      }
    }
  }
}

// Use `contextBridge` APIs to expose Electron APIs to
// renderer only if context isolation is enabled, otherwise
// just add to the DOM global.
if (process.contextIsolated) {
  try {
    contextBridge.exposeInMainWorld('electron', electronAPI)
    contextBridge.exposeInMainWorld('api', api)
  } catch (error) {
    console.error(error)
  }
} else {
  // @ts-ignore (define in dts)
  window.electron = electronAPI
  // @ts-ignore (define in dts)
  window.api = api
}
