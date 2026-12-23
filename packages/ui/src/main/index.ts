import './utils/hide-dock-if-headless'
import overrideConsole from './utils/overrideConsole'
import minimist from 'minimist'
import { app } from 'electron'
import path from 'node:path'
import fs from 'node:fs'
import { isJsonStorageError } from '@geekgeekrun/utils/atomic-json.mjs'
import { AUTO_CHAT_ERROR_EXIT_CODE } from '../common/enums/auto-start-chat'
import { errorCode } from '../common/utils/error'
import { HEADLESS_MODES } from './utils/dock-visibility'
import { isUninstallRequested, runUninstallPreProcess } from './features/uninstall-pre-process'

const isUiDev = process.env.NODE_ENV === 'development'
const enableLogToFile = process.env.GEEKGEEKRUN_ENABLE_LOG_TO_FILE === String(1)
if (isUiDev || enableLogToFile) {
  overrideConsole()
}
console.log('NODE_ENV:', process.env.NODE_ENV)

// 捕获未处理的 EPIPE 错误
process.on('uncaughtException', (err) => {
  if (errorCode(err) === 'EPIPE' || errorCode(err) === 'ERR_STREAM_DESTROYED') {
    return
  }
  throw err
})

console.log('argv:', process.argv)
if (isUninstallRequested(process.argv, isUiDev)) {
  void runUninstallPreProcess()
} else {
const commandlineArgs = minimist(isUiDev ? process.argv.slice(2) : process.argv.slice(1))
console.log('parsed commandline args:', commandlineArgs)

const runMode = commandlineArgs['mode']

// Keep the GUI profile (including its existing encryption key) in the same place.
// Headless/background Electron processes must not overwrite the GUI's Local State.
// BOSS configuration, cookies and databases still use the shared runtime directory.
const backgroundModes = HEADLESS_MODES
const guiProfilePath = process.env.GEEKGEEKRUN_RUNTIME_DIR
  ? path.join(process.env.GEEKGEEKRUN_RUNTIME_DIR, 'electron-profile')
  : app.getPath('userData')
if (backgroundModes.has(runMode) || process.env.GEEKGEEKRUN_RUNTIME_DIR) {
  const profilePath = backgroundModes.has(runMode)
    ? path.join(guiProfilePath, 'process-profiles', runMode)
    : guiProfilePath
  fs.mkdirSync(profilePath, { recursive: true })
  app.setPath('userData', profilePath)
}

;(async () => {
  // Load data-directory readers inside the error boundary, including failures in
  // a queued task's frozen configuration before its worker has initialized.
  const { runCommon } = await import('./features/run-common')
  const { launchDaemon } = await import('./flow/OPEN_SETTING_WINDOW/launch-daemon')
  switch (runMode) {
    // #region internal use
    case 'geekAutoStartWithBossMain': {
      const { waitForProcessHandShakeAndRunAutoChat } = await import(
        './flow/GEEK_AUTO_START_CHAT_WITH_BOSS_MAIN/index'
      )
      await waitForProcessHandShakeAndRunAutoChat()
      break
    }
    case 'downloadDependenciesForInit': {
      const { downloadDependenciesForInit } = await import('./flow/DOWNLOAD_DEPENDENCIES/index')
      downloadDependenciesForInit()
      break
    }
    case 'launchBossZhipinLoginPageWithPreloadExtension': {
      const { launchBossZhipinLoginPageWithPreloadExtension } = await import(
        './flow/LAUNCH_BOSS_ZHIPIN_LOGIN_PAGE_WITH_PRELOAD_EXTENSION'
      )
      await launchBossZhipinLoginPageWithPreloadExtension()
      break
    }
    case 'launchBossSite': {
      const { launchBossSite } = await import('./flow/LAUNCH_BOSS_SITE')
      await launchBossSite()
      break
    }
    case 'readNoReplyAutoReminderMain': {
      const { runEntry } = await import('./flow/READ_NO_REPLY_AUTO_REMINDER_MAIN/index')
      await runEntry()
      break
    }
    case 'jobStatusPollMain': {
      const { runEntry } = await import('./flow/JOB_STATUS_POLL_MAIN/index')
      await runEntry()
      break
    }
    case 'launchDaemon': {
      await import('./flow/LAUNCH_DAEMON')
      break
    }
    // #endregion

    // #region user entry
    case 'geekAutoStartWithBoss': {
      app.dock?.hide()
      await launchDaemon()
      const { isAlreadyRunning } = await runCommon({
        mode: 'geekAutoStartWithBossMain'
      })
      if (isAlreadyRunning) {
        process.exit(0)
      }
      break
    }
    case 'readNoReplyAutoReminder': {
      app.dock?.hide()
      await launchDaemon()
      const { isAlreadyRunning } = await runCommon({
        mode: 'readNoReplyAutoReminderMain'
      })
      if (isAlreadyRunning) {
        process.exit(0)
      }
      break
    }
    default: {
      globalThis.GEEKGEEKRUN_PROCESS_ROLE = 'ui'
      // Claim the GUI before starting a daemon; a second GUI must not create another queue.
      if (!app.requestSingleInstanceLock()) { app.exit(0); return }
      await launchDaemon()
      const { openSettingWindow } = await import('./flow/OPEN_SETTING_WINDOW/index')
      await openSettingWindow()
      break
    }
    // #region
  }
})().catch((error) => {
  if (isJsonStorageError(error)) {
    console.error(error.message)
    app.exit(AUTO_CHAT_ERROR_EXIT_CODE.JSON_STORAGE_UNAVAILABLE)
    return
  }
  throw error
})
}
