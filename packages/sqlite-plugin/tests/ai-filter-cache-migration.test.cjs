const test = require('node:test')
const assert = require('node:assert/strict')
let Database
try { Database = require('better-sqlite3'); new Database(':memory:').close() } catch { Database = null }

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

test('migration #19 creates ai_filter_verification_cache (with LRU eviction) and ai_job_match_record while preserving existing indexes', {
  skip: !Database && 'Run with the project Electron runtime for native SQLite'
}, async () => {
  const { default: SqlitePlugin, initDb } = require('../dist/index.js')
  const {
    getAiFilterCacheEntries,
    upsertAiFilterCacheEntries,
    saveAiJobMatchRecord
  } = require('../dist/handlers.js')

  const ds = await initDb(':memory:')
  ds.setOptions({ logging: false })
  try {
    const migrations = await ds.query('SELECT name FROM migrations ORDER BY id ASC')
    assert.equal(migrations.length, 19)
    assert.ok(migrations.some((m) => m.name === 'AddAiFilterCacheAndMatchInsight1795000002000'))

    // Verify existing history indexes were NOT dropped by migration #19
    const indexes = await ds.query(`SELECT name FROM sqlite_master WHERE type = 'index'`)
    const indexNames = new Set(indexes.map((r) => r.name))
    assert.ok(indexNames.has('idx_chat_startup_user_date'))
    assert.ok(indexNames.has('idx_not_suit_user_date'))
    assert.ok(indexNames.has('IDX_ai_filter_cache_last_accessed'))
    assert.ok(indexNames.has('IDX_ai_job_match_job_id'))

    // Insert k1, k2 sequentially, then touch k1 so k2 becomes least-recently-used
    await upsertAiFilterCacheEntries(
      ds,
      [
        {
          cacheKey: 'k1',
          stage: 'list',
          promptHash: 'ph1',
          model: 'deepseek-chat',
          encryptJobId: 'job-1',
          jobHash: 'jh1',
          decision: { status: 'match', matchScore: 90, explain: '匹配极高' }
        }
      ],
      { maxEntries: 10 }
    )
    await sleep(15)
    await upsertAiFilterCacheEntries(
      ds,
      [
        {
          cacheKey: 'k2',
          stage: 'list',
          promptHash: 'ph1',
          model: 'deepseek-chat',
          encryptJobId: 'job-2',
          jobHash: 'jh2',
          decision: { status: 'mismatch', matchScore: 20, explain: '薪资偏低' }
        }
      ],
      { maxEntries: 10 }
    )
    await sleep(15)

    // Reading k1 updates its lastAccessedAt, making k2 the oldest
    const hitBeforeEvict = await getAiFilterCacheEntries(ds, ['k1'])
    assert.equal(hitBeforeEvict.get('k1')?.matchScore, 90)
    await sleep(15)

    // Inserting k3 with maxEntries=2 MUST evict k2 while preserving k1 and k3
    await upsertAiFilterCacheEntries(
      ds,
      [
        {
          cacheKey: 'k3',
          stage: 'detail',
          promptHash: 'ph1',
          model: 'deepseek-chat',
          encryptJobId: 'job-3',
          jobHash: 'jh3',
          decision: { status: 'match', matchScore: 84, explain: '职责契合' }
        }
      ],
      { maxEntries: 2 }
    )

    const remaining = await ds.query('SELECT cacheKey FROM ai_filter_verification_cache ORDER BY cacheKey ASC')
    assert.deepEqual(
      remaining.map((r) => r.cacheKey),
      ['k1', 'k3']
    )

    // Save AI match record directly
    await saveAiJobMatchRecord(ds, {
      encryptJobId: 'job-1',
      runRecordId: 7,
      stage: 'detail',
      status: 'match',
      matchScore: 92,
      explain: '技术栈与城市完全契合',
      reason: '',
      thinkingContent: '推理摘要',
      model: 'deepseek-reasoner'
    })
    const rows = await ds.query('SELECT * FROM ai_job_match_record WHERE encryptJobId = ?', ['job-1'])
    assert.equal(rows.length, 1)
    assert.equal(rows[0].matchScore, 92)
    assert.equal(rows[0].explain, '技术栈与城市完全契合')
    assert.equal(rows[0].thinkingContent, '推理摘要')
  } finally {
    await ds.destroy()
  }

  // Verify SqlitePlugin hooks.aiJobMatchEvaluated persists automatically
  const callbacks = {}
  const hook = (name) => ({ tap(_n, fn) { callbacks[name] = fn }, tapPromise(_n, fn) { callbacks[name] = fn } })
  const hooks = new Proxy({}, { get: (_t, name) => hook(name) })
  const plugin = new SqlitePlugin(':memory:', { runRecordId: 42 })
  const ds2 = await plugin.initPromise
  ds2.setOptions({ logging: false })
  try {
    plugin.apply(hooks)
    await callbacks.aiJobMatchEvaluated({
      encryptJobId: 'job-hook-1',
      stage: 'list',
      status: 'match',
      matchScore: 86,
      explain: 'Hook 自动入库见解',
      model: 'gpt-5'
    })
    const persisted = await ds2.query('SELECT * FROM ai_job_match_record WHERE encryptJobId = ?', ['job-hook-1'])
    assert.equal(persisted.length, 1)
    assert.equal(persisted[0].runRecordId, 42)
    assert.equal(persisted[0].matchScore, 86)
    assert.equal(persisted[0].explain, 'Hook 自动入库见解')
  } finally {
    await ds2.destroy()
  }
})
