import { app, BrowserWindow } from 'electron'
import { applyDockPolicy } from './dock-visibility'

/**
 * 副作用模块：被 `main/index.ts` 最先引入，在任何重模块加载之前即按进程类型隐藏无界面进程的 Dock 图标。
 */
applyDockPolicy({
  app: app as never,
  argv: process.argv,
  countWindows: () => BrowserWindow.getAllWindows().length
})
