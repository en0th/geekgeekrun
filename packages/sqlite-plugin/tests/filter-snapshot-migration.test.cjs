const test = require('node:test')
const assert = require('node:assert/strict')
let Database
try { Database = require('better-sqlite3'); new Database(':memory:').close() } catch { Database = null }

test('migration #18 creates deduplicated filter_condition_snapshot and links chat & not-suit logs while preserving all view columns', {
  skip: !Database && 'Run with the project Electron runtime for native SQLite'
}, async () => {
  const { default: SqlitePlugin, initDb } = require('../dist/index.js')
  const {
    ensureFilterConditionSnapshot,
    saveChatStartupRecord,
    saveMarkAsNotSuitRecord
  } = require('../dist/handlers.js')

  const ds = await initDb(':memory:')
  ds.setOptions({ logging: false })
  try {
    const migrations = await ds.query('SELECT name FROM migrations ORDER BY id ASC')
    assert.ok(migrations.length >= 18)
    assert.ok(migrations.some((m) => m.name === 'AddFilterConditionSnapshot1795000001000'))

    const snapshot = { schemaVersion: 4, city: { values: ['上海'] }, salary: { enabled: true, low: 25, high: 45 } }
    const id1 = await ensureFilterConditionSnapshot(ds, snapshot)
    const id2 = await ensureFilterConditionSnapshot(ds, snapshot)
    assert.equal(id1, id2)
    assert.match(id1, /^[a-f0-9]{64}$/)

    const snapshots = await ds.query('SELECT * FROM filter_condition_snapshot')
    assert.equal(snapshots.length, 1)
    assert.deepEqual(JSON.parse(snapshots[0].content), snapshot)

    await ds.query(
      `INSERT INTO job_info (encryptJobId, jobName, positionName, salaryLow, salaryHigh, salaryMonth, salaryDesc, salaryUnit, salaryAmountLow, salaryAmountHigh, jobNatureName, experienceName, degreeName, description, encryptBossId, encryptCompanyId)
       VALUES ('job-1', '前端工程师', '前端', 25, 45, 14, '25-45K·14薪', 'K/月', 25, 45, '全职', '3-5年', '本科', 'JD', 'boss-1', 'comp-1')`
    )
    await ds.query(`INSERT INTO user_info (encryptUserId, name) VALUES ('u-1', '求职者')`)
    await ds.query(`INSERT INTO boss_info (encryptBossId, encryptCompanyId, name, date, title) VALUES ('boss-1', 'comp-1', '王经理', '2026-12-23', 'HR')`)
    await ds.query(`INSERT INTO company_info (encryptCompanyId, name, brandName) VALUES ('comp-1', '某公司全称', '某公司')`)

    await saveChatStartupRecord(
      ds,
      { jobInfo: { encryptId: 'job-1' } },
      { encryptUserId: 'u-1' },
      { filterConditionSnapshot: snapshot }
    )
    await saveMarkAsNotSuitRecord(
      ds,
      { jobInfo: { encryptId: 'job-1' } },
      { encryptUserId: 'u-1' },
      { markReason: 1, notSuitReasons: [1, 2], filterConditionSnapshot: snapshot }
    )

    const vChat = await ds.query('SELECT * FROM v_chat_startup_log')
    assert.equal(vChat.length, 1)
    assert.equal(vChat[0].filterConditionSnapshotId, id1)
    // Ensure existing columns on v_chat_startup_log remain intact
    assert.equal(vChat[0].salaryUnit, 'K/月')
    assert.equal(vChat[0].jobNatureName, '全职')

    const vMark = await ds.query('SELECT * FROM v_mark_as_not_suit_log')
    assert.equal(vMark.length, 1)
    assert.equal(vMark[0].filterConditionSnapshotId, id1)
    assert.equal(vMark[0].notSuitReasons, '[1,2]')
    assert.equal(vMark[0].salaryAmountLow, 25)

    // Still deduplicated to exactly 1 snapshot row
    const afterSnapshots = await ds.query('SELECT * FROM filter_condition_snapshot')
    assert.equal(afterSnapshots.length, 1)
  } finally {
    await ds.destroy()
  }

  // Verify SqlitePlugin automatically attaches filterConditionSnapshot via hooks
  const callbacks = {}
  const hook = (name) => ({ tap(_n, fn) { callbacks[name] = fn }, tapPromise(_n, fn) { callbacks[name] = fn } })
  const hooks = new Proxy({}, { get: (_t, name) => hook(name) })
  const plugin = new SqlitePlugin(':memory:', {
    filterConditionSnapshot: { schemaVersion: 4, city: { values: ['北京'] } }
  })
  const ds2 = await plugin.initPromise
  ds2.setOptions({ logging: false })
  try {
    plugin.apply(hooks)
    plugin.userInfo = { encryptUserId: 'u-2' }
    await callbacks.newChatStartup({ jobInfo: { encryptId: 'job-2' } }, {})
    const rows = await ds2.query('SELECT filterConditionSnapshotId FROM chat_startup_log')
    assert.equal(rows.length, 1)
    assert.match(rows[0].filterConditionSnapshotId, /^[a-f0-9]{64}$/)
  } finally {
    await ds2.destroy()
  }
})
