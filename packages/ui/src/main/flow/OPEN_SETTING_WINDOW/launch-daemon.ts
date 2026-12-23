import { spawn } from 'child_process'
import { app } from 'electron'
import {
  ensureStorageFileExist,
  writeStorageFile,
  readStorageFile,
  storageFilePath
} from '@geekgeekrun/geek-auto-start-chat-with-boss/runtime-file-utils.mjs'
import { randomUUID } from 'node:crypto'
import path from 'node:path'
import { connectToDaemon } from './connect-to-daemon'

export type DaemonLaunchResult =
  | { ok: true }
  | { ok: false; reason: 'spawn-error' | 'connect-error'; message: string; detail?: string }

let lastDaemonLaunchResult: DaemonLaunchResult = { ok: true }

export function getLastDaemonLaunchResult(): DaemonLaunchResult {
  return lastDaemonLaunchResult
}

export async function ensureIpcPipeName({ isReset = false }: { isReset?: boolean } = {}) {
  if (isReset) {
    await writeStorageFile('ipc-pipe-name', '', { isJson: false })
  }
  let ipcPipeName = readStorageFile('ipc-pipe-name', { isJson: false })
  if (!ipcPipeName) {
    ipcPipeName = `geekgeekrun-d_${randomUUID()}`
    ensureStorageFileExist()
    await writeStorageFile('ipc-pipe-name', ipcPipeName, { isJson: false })
  }
  process.env.GEEKGEEKRUND_PIPE_NAME = ipcPipeName
  // the daemon keeps finished task runs here (task queue page, history tab)
  process.env.GEEKGEEKRUND_TASK_HISTORY_FILE = path.join(storageFilePath, 'task-history.json')
  return ipcPipeName
}

export async function launchDaemon(): Promise<DaemonLaunchResult> {
  let daemonProcess
  let lastError: unknown = null
  async function startDaemon() {
    console.log('启动守护进程...')
    // 添加参数使守护进程在后台运行，不显示 UI
    daemonProcess = spawn(
      process.argv[0],
      !app.isPackaged ? [app.getAppPath(), `--mode=launchDaemon`] : [`--mode=launchDaemon`],
      {
        stdio: ['ignore', 'pipe', 'pipe', 'pipe'],
        detached: true,
        env: {
          ...process.env
        }
      }
    )

    daemonProcess.stdout.on('data', (data) => {
      // the daemon writes its own log file entries; the relay only matters at debug level
      console.debug(`守护进程输出: ${data}`)
    })

    daemonProcess.stderr.on('data', (data) => {
      console.error(`守护进程错误: ${data}`)
    })

    return new Promise((resolve, reject) => {
      let settled = false
      const settle = (fn: (v: unknown) => void, val: unknown) => {
        if (settled) return
        settled = true
        fn(val)
      }
      daemonProcess.once('error', (err) => settle(reject, err))
      daemonProcess.once('exit', (code, signal) =>
        settle(reject, new Error(`守护进程提前退出（code=${code ?? 'null'}, signal=${signal ?? 'null'}）`))
      )
      daemonProcess.stdio[3].on('data', (rawData) => {
        let data
        try {
          data = JSON.parse(rawData.toString())
          if (data.type === 'DAEMON_READY') {
            settle(resolve, true)
          } else if (data.type === 'DAEMON_FATAL') {
            settle(reject, new Error(data.error))
          }
        } catch (err) {
          console.error('', err)
        }
      })
    })
  }
  await ensureIpcPipeName()
  try {
    await connectToDaemon()
    lastDaemonLaunchResult = { ok: true }
    return lastDaemonLaunchResult
  } catch (err) {
    lastError = err
    let isDaemonLaunched = false
    console.log('cannot connect to daemon, try to launch it', err)
    // 启动守护进程
    try {
      await startDaemon()
      isDaemonLaunched = true
    } catch (startErr) {
      lastError = startErr
      console.log('cannot launch to daemon, try to change port', startErr)
      daemonProcess?.kill('SIGKILL')
      await ensureIpcPipeName({ isReset: true })
      try {
        await startDaemon()
        isDaemonLaunched = true
      } catch (retryErr) {
        lastError = retryErr
        console.log('cannot launch to daemon, try to change port failed', retryErr)
      }
    }
    if (isDaemonLaunched) {
      try {
        await connectToDaemon()
        lastDaemonLaunchResult = { ok: true }
        return lastDaemonLaunchResult
      } catch (connectErr) {
        lastError = connectErr
        lastDaemonLaunchResult = {
          ok: false,
          reason: 'connect-error',
          message: '核心服务已启动但连接失败，请点击重试或检查本地权限。',
          detail: connectErr instanceof Error ? connectErr.message : String(connectErr)
        }
        return lastDaemonLaunchResult
      }
    }
    lastDaemonLaunchResult = {
      ok: false,
      reason: 'spawn-error',
      message: '核心服务启动失败，请点击重试；若持续失败可尝试重新打开应用。',
      detail: lastError instanceof Error ? lastError.message : String(lastError ?? '')
    }
    return lastDaemonLaunchResult
  }
}
