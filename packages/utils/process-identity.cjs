const childProcess = require('node:child_process')

const START_TIME_QUERY_TIMEOUT_MS = 10_000

function isProcessAlive(pid) {
  if (!Number.isInteger(pid) || pid <= 0) return false
  try {
    process.kill(pid, 0)
    return true
  } catch (err) {
    return err?.code === 'EPERM'
  }
}

function readProcessStartTime(pid) {
  if (!Number.isInteger(pid) || pid <= 0) return null
  try {
    if (process.platform === 'win32') {
      const result = childProcess.spawnSync(
        'powershell',
        [
          '-NoProfile',
          '-NonInteractive',
          '-Command',
          `$p = Get-Process -Id ${pid} -ErrorAction SilentlyContinue; if ($p) { $p.StartTime.ToUniversalTime().ToFileTimeUtc() } else { (Get-CimInstance Win32_Process -Filter "ProcessId=${pid}").CreationDate.ToFileTimeUtc() }`
        ],
        {
          encoding: 'utf-8',
          timeout: START_TIME_QUERY_TIMEOUT_MS,
          windowsHide: true
        }
      )
      if (result.status !== 0) return null
      const fileTime = Number.parseInt(String(result.stdout).trim(), 10)
      if (!Number.isFinite(fileTime) || fileTime <= 0) return null
      return Math.floor(fileTime / 10_000 - 11_644_473_600_000)
    }
    const result = childProcess.spawnSync('ps', ['-o', 'lstart=', '-p', String(pid)], {
      encoding: 'utf-8',
      timeout: START_TIME_QUERY_TIMEOUT_MS,
      windowsHide: true,
      env: { ...process.env, LC_ALL: 'C', LANG: 'C' }
    })
    if (result.status !== 0) return null
    const parsed = Date.parse(String(result.stdout).trim())
    return Number.isFinite(parsed) && parsed > 0 ? parsed : null
  } catch {
    return null
  }
}

/**
 * 交叉核验 PID 是否仍属于原进程而非被操作系统复用：
 * 若进程实际启动时刻晚于预期启动时刻 + 容差窗口，则判定为 PID 已被新进程复用。
 */
function isSameProcessInstance(
  pid,
  expectedStartedAt,
  {
    toleranceMs = 5000,
    isAlive = isProcessAlive,
    readStartTime = readProcessStartTime
  } = {}
) {
  if (!isAlive(pid)) return false
  if (!Number.isFinite(expectedStartedAt) || expectedStartedAt <= 0) return true
  const actualStart = readStartTime(pid)
  if (actualStart === null) return true
  return actualStart <= expectedStartedAt + toleranceMs
}

module.exports = {
  isProcessAlive,
  readProcessStartTime,
  isSameProcessInstance
}
