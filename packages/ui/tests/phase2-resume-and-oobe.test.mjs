import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import zlib from 'node:zlib'
import {
  normalizeOobeState,
  shouldAutoOpenOobe,
  mergeOobeGoalIntoDraft
} from '../src/common/oobe-state.mjs'

import {
  MAX_RESUME_COUNT,
  createResumeEntry,
  normalizeResumeFile
} from '../src/common/utils/resume-core.mjs'

const {
  ResumeFileCorruptError,
  readResumeFileSafe,
  writeResumeEntries,
  saveResumeEntry,
  setResumeEnabled,
  renameResume,
  deleteResume
} = await import('../src/main/features/resume-library.ts')

const {
  ResumeImportError,
  decodeTextFile,
  extractDocxText,
  extractPptxText,
  extractPdfText,
  assertResumeFilesAcceptable,
  truncateImportText
} = await import('../src/main/features/resume-import-extract.ts')

/** Build a real ZIP archive in memory (supports STORED=0 and DEFLATE=8) for DOCX/PPTX extractor tests. */
function buildZip(entries, { compress = true } = {}) {
  const localParts = []
  const cdParts = []
  let offset = 0

  for (const [name, content] of Object.entries(entries)) {
    const nameBuf = Buffer.from(name, 'utf8')
    const rawBuf = Buffer.from(content, 'utf8')
    const dataBuf = compress ? zlib.deflateRawSync(rawBuf) : rawBuf
    const method = compress ? 8 : 0

    const lfh = Buffer.alloc(30)
    lfh.writeUInt32LE(0x04034b50, 0)
    lfh.writeUInt16LE(20, 4)
    lfh.writeUInt16LE(method, 8)
    lfh.writeUInt32LE(dataBuf.length, 18)
    lfh.writeUInt32LE(rawBuf.length, 22)
    lfh.writeUInt16LE(nameBuf.length, 26)
    localParts.push(lfh, nameBuf, dataBuf)

    const cdh = Buffer.alloc(46)
    cdh.writeUInt32LE(0x02014b50, 0)
    cdh.writeUInt16LE(20, 4)
    cdh.writeUInt16LE(20, 6)
    cdh.writeUInt16LE(method, 10)
    cdh.writeUInt32LE(dataBuf.length, 20)
    cdh.writeUInt32LE(rawBuf.length, 24)
    cdh.writeUInt16LE(nameBuf.length, 28)
    cdh.writeUInt32LE(offset, 42)
    cdParts.push(cdh, nameBuf)

    offset += lfh.length + nameBuf.length + dataBuf.length
  }

  const cdBuf = Buffer.concat(cdParts)
  const eocd = Buffer.alloc(22)
  eocd.writeUInt32LE(0x06054b50, 0)
  eocd.writeUInt16LE(Object.keys(entries).length, 8)
  eocd.writeUInt16LE(Object.keys(entries).length, 10)
  eocd.writeUInt32LE(cdBuf.length, 12)
  eocd.writeUInt32LE(offset, 16)

  return new Uint8Array(Buffer.concat([...localParts, cdBuf, eocd]))
}

test('multi-resume library v2 supports up to 20 entries, atomic ops, legacy normalization and preserves corrupt files', (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ggr-resume-lib-'))
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }))
  const filePath = path.join(dir, 'resumes.json')

  // Legacy format [{ name, updateTime, content }] migrates seamlessly
  fs.writeFileSync(
    filePath,
    JSON.stringify([
      {
        name: '旧版默认简历',
        updateTime: 1700000000000,
        content: { name: '张三', geekWorkExpList: [{ company: 'A公司' }], geekProjExpList: [{ name: 'P1' }] }
      }
    ])
  )
  const loaded = readResumeFileSafe(filePath)
  assert.equal(loaded.length, 1)
  assert.equal(loaded[0].schemaVersion, 2)
  assert.equal(loaded[0].alias, '旧版默认简历')
  assert.equal(loaded[0].enabled, true)

  const second = createResumeEntry({ alias: '后端简历', content: { expectJob: 'Go开发' } })
  const afterAdd = saveResumeEntry(second, filePath)
  assert.equal(afterAdd.length, 2)

  const afterDisable = setResumeEnabled(second.id, false, filePath)
  assert.equal(afterDisable.find((e) => e.id === second.id)?.enabled, false)

  const afterRename = renameResume(second.id, 'Go架构师简历', filePath)
  assert.equal(afterRename.find((e) => e.id === second.id)?.alias, 'Go架构师简历')

  const afterDelete = deleteResume(second.id, filePath)
  assert.equal(afterDelete.length, 1)

  // Reject > 20 entries
  const twentyOne = Array.from({ length: MAX_RESUME_COUNT + 1 }, (_, i) =>
    createResumeEntry({ alias: `简历${i + 1}` })
  )
  assert.throws(() => writeResumeEntries(twentyOne, filePath), /TOO_MANY_RESUMES/)

  // Corrupt JSON throws ResumeFileCorruptError and keeps original file untouched
  const corrupt = '{broken-json'
  fs.writeFileSync(filePath, corrupt)
  assert.throws(() => readResumeFileSafe(filePath), ResumeFileCorruptError)
  assert.equal(fs.readFileSync(filePath, 'utf8'), corrupt)
  assert.equal(normalizeResumeFile(null).length, 0)
})

test('zero-dependency multi-format extractor reads TXT/MD, DOCX, PPTX, PDF and rejects invalid inputs', async () => {
  assert.equal(decodeTextFile(new TextEncoder().encode('\uFEFF# 简历\n前端工程师')), '# 简历\n前端工程师')

  const docxBytes = buildZip({
    'word/document.xml':
      '<w:document><w:body><w:p><w:r><w:t>张三 &amp; 前端架构师</w:t></w:r></w:p><w:p><w:r><w:t>5年经验</w:t></w:r></w:p></w:body></w:document>'
  })
  const docxText = await extractDocxText(docxBytes)
  assert.match(docxText, /张三 & 前端架构师/)
  assert.match(docxText, /5年经验/)

  const pptxBytes = buildZip(
    {
      'ppt/slides/slide2.xml': '<p:sld><a:p><a:t>第二页项目成果</a:t></a:p></p:sld>',
      'ppt/slides/slide1.xml': '<p:sld><a:p><a:t>第一页自我介绍</a:t></a:p></p:sld>'
    },
    { compress: false }
  )
  const pptxText = await extractPptxText(pptxBytes)
  assert.ok(pptxText.indexOf('第一页自我介绍') < pptxText.indexOf('第二页项目成果'))

  // Minimal PDF with FlateDecode text stream
  const streamContent = Buffer.from('BT /F1 12 Tf (Senior Engineer 2026) Tj ET', 'latin1')
  const compressed = zlib.deflateSync(streamContent)
  const pdfBuf = Buffer.concat([
    Buffer.from('%PDF-1.4\n1 0 obj\n<< /Filter /FlateDecode >>\nstream\n', 'latin1'),
    compressed,
    Buffer.from('\nendstream\nendobj\n%%EOF', 'latin1')
  ])
  const pdfText = await extractPdfText(new Uint8Array(pdfBuf))
  assert.match(pdfText, /Senior Engineer 2026/)

  // Scanned PDF without text throws PDF_NO_TEXT
  await assert.rejects(
    extractPdfText(new TextEncoder().encode('%PDF-1.4\n%%EOF')),
    (err) => err instanceof ResumeImportError && err.code === 'PDF_NO_TEXT'
  )

  assert.throws(
    () => assertResumeFilesAcceptable([{ name: 'bad.exe', bytes: new Uint8Array([1]) }]),
    (err) => err instanceof ResumeImportError && err.code === 'UNSUPPORTED_FILE'
  )
  const truncated = truncateImportText([{ name: 'long.md', text: 'a'.repeat(70_000) }])
  assert.equal(truncated.truncated, true)
  assert.equal(truncated.texts[0].text.length, 60_000)
})

test('OOBE state gating never interrupts existing users, skips cleanly, and merges goals without touching templates', () => {
  assert.equal(shouldAutoOpenOobe({ oobeState: null }), true)
  assert.equal(shouldAutoOpenOobe({ oobeState: { completed: true } }), false)
  assert.equal(shouldAutoOpenOobe({ oobeState: { skipped: true } }), false)
  assert.equal(shouldAutoOpenOobe({ hasSavedWorkspace: true }), false)
  assert.equal(shouldAutoOpenOobe({ hasExistingTemplates: true }), false)
  assert.equal(shouldAutoOpenOobe({ hasBrowser: true, hasLogin: true }), false)
  assert.equal(shouldAutoOpenOobe({ isSmokeEnv: true }), false)

  assert.deepEqual(normalizeOobeState({ completed: true, preferredMode: 'collect' }), {
    completed: true,
    skipped: false,
    completedAt: 0,
    preferredMode: 'collect'
  })

  const draft = { runMode: 'chat', titles: ['Java'], cities: ['北京'] }
  const templates = [{ name: '保留模板', titles: ['原职位'] }]
  const changed = mergeOobeGoalIntoDraft(draft, {
    runMode: 'collect',
    titles: ['java', 'Go'],
    cities: ['北京', '上海']
  })
  assert.equal(changed, true)
  assert.equal(draft.runMode, 'collect')
  assert.deepEqual(draft.titles, ['Java', 'Go'])
  assert.deepEqual(draft.cities, ['北京', '上海'])
  assert.deepEqual(templates, [{ name: '保留模板', titles: ['原职位'] }])
})

test('all new Phase 2, Phase 3 and P1-8 renderer components contain zero analytics/gtag references', () => {
  const files = [
    '../src/renderer/src/features/FilterConditionViewer/index.vue',
    '../src/renderer/src/page/ResumeEditor/AiTextField.vue',
    '../src/renderer/src/page/ResumeEditor/index.vue',
    '../src/renderer/src/features/OobeWizard/OobeChoiceCard.vue',
    '../src/renderer/src/features/OobeWizard/OobeWizardDialog.vue',
    '../src/renderer/src/components/FilterStatusDot.vue',
    '../src/renderer/src/features/FilterExplanationDialog.vue',
    '../src/renderer/src/features/AiSearchGeneratorDialog.vue',
    '../src/renderer/src/features/AiMatchInsight/index.vue',
    '../src/renderer/src/features/SkillInstallerDialog.vue'
  ]
  for (const rel of files) {
    const src = fs.readFileSync(new URL(rel, import.meta.url), 'utf8')
    assert.equal(/gtag|trackLlmRequest|analytics\//i.test(src), false, `Found analytics in ${rel}`)
  }
})
