const test = require('node:test')
const assert = require('node:assert/strict')

const {
  isProcessAlive,
  readProcessStartTime,
  isSameProcessInstance
} = require('@geekgeekrun/utils/process-identity.cjs')
const {
  HEARTBEAT_INTERVAL_MS,
  UNRESPONSIVE_THRESHOLD_MS,
  LIVENESS_SCAN_INTERVAL_MS,
  SUSPEND_DRIFT_FACTOR,
  scanLiveness,
  startLivenessSupervisor
} = require('../liveness-supervisor.cjs')
const {
  SHORT_RUN_MS,
  BREAKER_WINDOW_MS,
  BREAKER_THRESHOLD,
  recordRunOutcome,
  shouldTripRestartLimit
} = require('../restart-breaker.cjs')

test('process-identity verifies live PID, rejects dead PID, reads OS start time and detects recycled PIDs', () => {
  assert.equal(isProcessAlive(process.pid), true)
  assert.equal(isProcessAlive(-1), false)
  assert.equal(isProcessAlive(0), false)
  assert.equal(isProcessAlive(999999999), false)

  const ownStart = readProcessStartTime(process.pid)
  assert.equal(typeof ownStart, 'number')
  assert.ok(ownStart > 0 && ownStart <= Date.now() + 5_000)

  // Same process instance passes within tolerance
  assert.equal(
    isSameProcessInstance(12345, 1_700_000_000_000, {
      toleranceMs: 5_000,
      isAlive: () => true,
      readStartTime: () => 1_700_000_002_000
    }),
    true
  )

  // Recycled PID (started significantly later than expectedStartedAt) is rejected
  assert.equal(
    isSameProcessInstance(12345, 1_700_000_000_000, {
      toleranceMs: 5_000,
      isAlive: () => true,
      readStartTime: () => 1_700_000_020_000
    }),
    false
  )

  // Dead PID returns false
  assert.equal(
    isSameProcessInstance(12345, 1_700_000_000_000, {
      isAlive: () => false,
      readStartTime: () => 1_700_000_000_000
    }),
    false
  )

  // Unavailable start time falls back safely to alive check
  assert.equal(
    isSameProcessInstance(12345, 1_700_000_000_000, {
      isAlive: () => true,
      readStartTime: () => null
    }),
    true
  )
})

test('liveness-supervisor detects stale workers and avoids false kills across OS sleep drift', () => {
  assert.equal(HEARTBEAT_INTERVAL_MS, 15_000)
  assert.equal(UNRESPONSIVE_THRESHOLD_MS, 60_000)
  assert.equal(LIVENESS_SCAN_INTERVAL_MS, 20_000)
  assert.equal(SUSPEND_DRIFT_FACTOR, 3)

  const base = 1_000_000
  const normal = scanLiveness({
    now: base + 20_000,
    lastScanAt: base,
    scanIntervalMs: 20_000,
    thresholdMs: 60_000,
    tasks: [
      { workerId: 'healthy', lastHeartbeatAt: base + 10_000 },
      { workerId: 'hung', lastHeartbeatAt: base - 50_000 }
    ]
  })
  assert.equal(normal.suspended, false)
  assert.deepEqual(normal.unresponsive, ['hung'])

  // OS sleep: elapsed (120s) > 20s * 3 => suspended=true, ZERO workers marked unresponsive
  const afterSleep = scanLiveness({
    now: base + 120_000,
    lastScanAt: base,
    scanIntervalMs: 20_000,
    thresholdMs: 60_000,
    tasks: [
      { workerId: 'worker-a', lastHeartbeatAt: base - 10_000 },
      { workerId: 'worker-b', lastHeartbeatAt: base }
    ]
  })
  assert.equal(afterSleep.suspended, true)
  assert.deepEqual(afterSleep.unresponsive, [])

  // Supervisor tick integration with fake clock
  let fakeNow = 2_000_000
  const tasks = [{ workerId: 'w1', lastHeartbeatAt: fakeNow }]
  const unresponsiveEvents = []
  let resumeCount = 0

  const sup = startLivenessSupervisor({
    listTasks: () => tasks,
    onUnresponsive: (id) => unresponsiveEvents.push(id),
    onResumeFromSuspend: (ts) => {
      resumeCount += 1
      for (const t of tasks) t.lastHeartbeatAt = ts
    },
    scanIntervalMs: 20_000,
    thresholdMs: 60_000,
    now: () => fakeNow
  })
  try {
    // Sleep 5 minutes -> should reset heartbeat instead of killing
    fakeNow += 300_000
    sup.tick()
    assert.equal(resumeCount, 1)
    assert.deepEqual(unresponsiveEvents, [])
    assert.equal(tasks[0].lastHeartbeatAt, fakeNow)

    // Advance 20s x 4 without heartbeat -> exceeds 60s threshold -> triggers unresponsive
    fakeNow += 20_000
    sup.tick()
    fakeNow += 20_000
    sup.tick()
    fakeNow += 20_000
    sup.tick()
    assert.deepEqual(unresponsiveEvents, [])
    fakeNow += 20_000
    sup.tick()
    assert.deepEqual(unresponsiveEvents, ['w1'])
  } finally {
    sup.stop()
  }
})

test('restart-breaker resets on healthy run, prunes expired window, and trips at 10 short runs in 10 minutes', () => {
  assert.equal(SHORT_RUN_MS, 60_000)
  assert.equal(BREAKER_WINDOW_MS, 600_000)
  assert.equal(BREAKER_THRESHOLD, 10)

  let history = []
  let now = 10_000_000

  // 9 short runs do NOT trip
  for (let i = 0; i < 9; i += 1) {
    now += 10_000
    history = recordRunOutcome(history, now, 15_000)
  }
  assert.equal(history.length, 9)
  assert.equal(shouldTripRestartLimit(history, now), false)

  // Healthy run (>= 60s) clears history completely
  now += 65_000
  history = recordRunOutcome(history, now, 65_000)
  assert.deepEqual(history, [])
  assert.equal(shouldTripRestartLimit(history, now), false)

  // 10 consecutive short runs within window trips breaker
  for (let i = 0; i < 10; i += 1) {
    now += 5_000
    history = recordRunOutcome(history, now, 5_000)
  }
  assert.equal(history.length, 10)
  assert.equal(shouldTripRestartLimit(history, now), true)

  // After window expires, old short runs are pruned and no longer trip
  const later = now + BREAKER_WINDOW_MS + 1_000
  assert.equal(shouldTripRestartLimit(history, later), false)
  history = recordRunOutcome(history, later, 5_000)
  assert.equal(history.length, 1)
  assert.equal(shouldTripRestartLimit(history, later), false)
})
