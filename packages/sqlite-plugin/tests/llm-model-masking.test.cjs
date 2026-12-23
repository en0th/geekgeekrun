const test = require('node:test')
const assert = require('node:assert/strict')
let Database
try { Database = require('better-sqlite3'); new Database(':memory:').close() } catch { Database = null }

test('migration #17 creates llm_model, masks legacy plaintext secrets, and never stores raw keys on new writes', {
  skip: !Database && 'Run with the project Electron runtime for native SQLite'
}, async () => {
  const { initDb } = require('../dist/index.js')
  const { saveGptCompletionRequestRecord } = require('../dist/handlers.js')
  const { maskApiSecret, getModelHashId } = require('@geekgeekrun/utils/api-secret.cjs')

  const ds = await initDb(':memory:')
  ds.setOptions({ logging: false })
  try {
    const migrations = await ds.query('SELECT name FROM migrations ORDER BY id ASC')
    assert.ok(migrations.length >= 17)
    assert.ok(migrations.some((m) => m.name === 'AddLlmModelTableAndHash1795000000000'))

    const rawSecret = 'sk-plaintext-super-secret-9988'
    const url = 'https://api.deepseek.com/v1'
    const model = 'deepseek-v4-pro'
    const expectedHash = getModelHashId(url, rawSecret, model)
    const expectedMask = maskApiSecret(rawSecret)

    await saveGptCompletionRequestRecord(ds, [{
      providerCompleteApiUrl: url,
      model,
      providerApiSecret: rawSecret,
      requestStartTime: new Date('2026-12-23T10:00:00Z'),
      requestEndTime: new Date('2026-12-23T10:00:01Z'),
      hasError: false,
      errorMessage: '',
      completionTokens: 20,
      promptTokens: 100,
      totalTokens: 120,
      requestScene: 1
    }])

    const usageRows = await ds.query('SELECT * FROM llm_model_usage_record')
    assert.equal(usageRows.length, 1)
    assert.equal(usageRows[0].providerApiSecret, expectedMask)
    assert.equal(usageRows[0].modelHashId, expectedHash)
    assert.equal(String(usageRows[0].providerApiSecret).includes('plaintext'), false)

    const modelRows = await ds.query('SELECT * FROM llm_model')
    assert.equal(modelRows.length, 1)
    assert.equal(modelRows[0].modelHashId, expectedHash)
    assert.equal(modelRows[0].providerApiSecret, expectedMask)
    assert.equal(modelRows[0].model, model)

    const viewRows = await ds.query('SELECT * FROM v_llm_model_usage_record')
    assert.equal(viewRows.length, 1)
    assert.equal(viewRows[0].modelHashId, expectedHash)
    assert.equal(viewRows[0].providerApiSecret, expectedMask)

    // Verify migration up() directly backfills & irreversibly masks legacy plaintext rows.
    const legacySecret = 'sk-legacy-unmasked-key-1234'
    await ds.query(
      `INSERT INTO llm_model_usage_record (providerCompleteApiUrl, model, providerApiSecret, requestStartTime, requestEndTime, hasError, errorMessage)
       VALUES (?, ?, ?, ?, ?, 0, '')`,
      [url, 'legacy-model', legacySecret, '2026-01-01 00:00:00', '2026-01-01 00:00:01']
    )
    const { AddLlmModelTableAndHash1795000000000 } = require('../dist/migrations/1795000000000-AddLlmModelTableAndHash.js')
    const qr = ds.createQueryRunner()
    try {
      await new AddLlmModelTableAndHash1795000000000().up(qr)
    } finally {
      await qr.release()
    }
    const migrated = await ds.query(`SELECT * FROM llm_model_usage_record WHERE model = 'legacy-model'`)
    assert.equal(migrated[0].providerApiSecret, maskApiSecret(legacySecret))
    assert.equal(migrated[0].modelHashId, getModelHashId(url, legacySecret, 'legacy-model'))
    assert.equal(String(migrated[0].providerApiSecret).includes('unmasked'), false)
  } finally {
    await ds.destroy()
  }
})
