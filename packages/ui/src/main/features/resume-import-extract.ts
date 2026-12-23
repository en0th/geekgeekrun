import zlib from 'node:zlib'
import {
  MAX_IMPORT_FILE_COUNT,
  MAX_IMPORT_FILE_SIZE,
  MAX_IMPORT_IMAGE_COUNT,
  MAX_IMPORT_TEXT_CHARS,
  SUPPORTED_RESUME_EXTENSIONS,
  SUPPORTED_RESUME_IMAGE_EXTENSIONS,
  SUPPORTED_RESUME_TEXT_EXTENSIONS,
  extensionOf,
  isImageResumeFile,
  isSupportedResumeFile
} from '../../common/utils/resume-import-core.mjs'

export {
  MAX_IMPORT_FILE_COUNT,
  MAX_IMPORT_FILE_SIZE,
  MAX_IMPORT_IMAGE_COUNT,
  MAX_IMPORT_TEXT_CHARS,
  SUPPORTED_RESUME_EXTENSIONS,
  SUPPORTED_RESUME_IMAGE_EXTENSIONS,
  SUPPORTED_RESUME_TEXT_EXTENSIONS,
  extensionOf,
  isImageResumeFile,
  isSupportedResumeFile
}

/**
 * 零第三方依赖的纯 Node 简历文本抽取模块（供导入流程与单元测试直接复用）。
 *
 * - TXT / Markdown：UTF-8 解码
 * - DOCX / PPTX：基于 node:zlib 原生解析 ZIP 中央目录并提取 XML 段落文本
 * - PDF：解析文本对象（BT...ET / Tj / TJ / FlateDecode 流）；扫描件抛出 PDF_NO_TEXT 引导图片导入
 */
export class ResumeImportError extends Error {
  readonly code: string

  constructor(code: string, message: string) {
    super(message)
    this.name = 'ResumeImportError'
    this.code = code
  }
}

const XML_ENTITIES: Record<string, string> = {
  '&lt;': '<',
  '&gt;': '>',
  '&quot;': '"',
  '&apos;': "'",
  '&amp;': '&',
  '&nbsp;': ' '
}

export function decodeXmlEntities(text: string): string {
  return text
    .replace(/&#x([0-9a-f]+);/gi, (_, hex: string) =>
      String.fromCodePoint(Number.parseInt(hex, 16))
    )
    .replace(/&#(\d+);/g, (_, dec: string) => String.fromCodePoint(Number(dec)))
    .replace(/&(lt|gt|quot|apos|amp|nbsp);/g, (entity) => XML_ENTITIES[entity] ?? entity)
}

export function xmlToText(xml: string): string {
  return decodeXmlEntities(
    xml
      .replace(/<w:tab\b[^>]*\/>/gi, '\t')
      .replace(/<w:br\b[^>]*\/>/gi, '\n')
      .replace(/<\/w:p>/gi, '\n')
      .replace(/<\/a:p>/gi, '\n')
      .replace(/<[^>]+>/g, '')
  )
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
}

export function decodeTextFile(bytes: Uint8Array): string {
  return new TextDecoder('utf-8', { fatal: false }).decode(bytes).replace(/^\uFEFF/, '').trim()
}

const EOCD_SIG = 0x06054b50
const CD_SIG = 0x02014b50
const LFH_SIG = 0x04034b50

/** 轻量纯 Node ZIP 解包器，仅读取所需文本条目（支持 STORED=0 与 DEFLATE=8）。 */
export function readZipEntries(bytes: Uint8Array): Map<string, Buffer> {
  const buf = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  const minOffset = Math.max(0, buf.length - 65557)
  let eocdOffset = -1
  for (let i = buf.length - 22; i >= minOffset; i -= 1) {
    if (buf.readUInt32LE(i) === EOCD_SIG) {
      eocdOffset = i
      break
    }
  }
  if (eocdOffset < 0) {
    throw new ResumeImportError('ZIP_INVALID', '压缩文档格式无效')
  }
  const totalEntries = buf.readUInt16LE(eocdOffset + 10)
  const cdOffset = buf.readUInt32LE(eocdOffset + 16)
  const entries = new Map<string, Buffer>()

  let offset = cdOffset
  for (let i = 0; i < totalEntries && offset + 46 <= buf.length; i += 1) {
    if (buf.readUInt32LE(offset) !== CD_SIG) break
    const method = buf.readUInt16LE(offset + 10)
    const compressedSize = buf.readUInt32LE(offset + 20)
    const fileNameLen = buf.readUInt16LE(offset + 28)
    const extraLen = buf.readUInt16LE(offset + 30)
    const commentLen = buf.readUInt16LE(offset + 32)
    const localHeaderOffset = buf.readUInt32LE(offset + 42)
    const name = buf.subarray(offset + 46, offset + 46 + fileNameLen).toString('utf8')
    offset += 46 + fileNameLen + extraLen + commentLen

    if (localHeaderOffset + 30 > buf.length || buf.readUInt32LE(localHeaderOffset) !== LFH_SIG) {
      continue
    }
    const localNameLen = buf.readUInt16LE(localHeaderOffset + 26)
    const localExtraLen = buf.readUInt16LE(localHeaderOffset + 28)
    const dataStart = localHeaderOffset + 30 + localNameLen + localExtraLen
    const dataEnd = dataStart + compressedSize
    if (dataEnd > buf.length) continue
    const slice = buf.subarray(dataStart, dataEnd)

    if (method === 0) {
      entries.set(name, Buffer.from(slice))
    } else if (method === 8) {
      try {
        entries.set(name, zlib.inflateRawSync(slice))
      } catch {
        // ignore corrupted individual entry
      }
    }
  }
  return entries
}

export async function extractDocxText(bytes: Uint8Array): Promise<string> {
  const entries = readZipEntries(bytes)
  const doc = entries.get('word/document.xml')
  if (!doc) throw new ResumeImportError('DOCX_NO_DOCUMENT', 'DOCX 中找不到正文')
  const text = xmlToText(doc.toString('utf8'))
  if (!text) throw new ResumeImportError('DOCX_EMPTY', 'DOCX 正文为空')
  return text
}

export async function extractPptxText(bytes: Uint8Array): Promise<string> {
  const entries = readZipEntries(bytes)
  const slideNames = [...entries.keys()]
    .filter((name) => /^ppt\/slides\/slide\d+\.xml$/.test(name))
    .sort((a, b) => {
      const numA = Number(a.match(/slide(\d+)\.xml$/)?.[1] ?? 0)
      const numB = Number(b.match(/slide(\d+)\.xml$/)?.[1] ?? 0)
      return numA - numB
    })
  if (!slideNames.length) throw new ResumeImportError('PPTX_NO_SLIDES', 'PPTX 中找不到幻灯片')
  const slides: string[] = []
  for (const name of slideNames) {
    const raw = entries.get(name)
    if (!raw) continue
    const text = xmlToText(raw.toString('utf8'))
    if (text) slides.push(text)
  }
  if (!slides.length) throw new ResumeImportError('PPTX_EMPTY', 'PPTX 中没有可提取的文字')
  return slides.join('\n\n')
}

function unescapePdfLiteral(raw: string): string {
  return raw
    .replace(/\\([0-7]{1,3})/g, (_, oct) => String.fromCharCode(parseInt(oct, 8)))
    .replace(/\\n/g, '\n')
    .replace(/\\r/g, '\r')
    .replace(/\\t/g, '\t')
    .replace(/\\\(/g, '(')
    .replace(/\\\)/g, ')')
    .replace(/\\\\/g, '\\')
}

function decodePdfHex(hex: string): string {
  const clean = hex.replace(/\s+/g, '')
  if (clean.length < 2) return ''
  const bytes = Buffer.from(clean.length % 2 === 1 ? clean + '0' : clean, 'hex')
  if (bytes.length >= 2 && bytes[0] === 0xfe && bytes[1] === 0xff) {
    let out = ''
    for (let i = 2; i + 1 < bytes.length; i += 2) {
      out += String.fromCharCode((bytes[i] << 8) | bytes[i + 1])
    }
    return out
  }
  return bytes.toString('utf8')
}

function extractTextFromPdfStream(streamText: string): string {
  const chunks: string[] = []
  const btBlocks = streamText.match(/BT[\s\S]*?ET/g) ?? []
  for (const block of btBlocks) {
    const parts: string[] = []
    const tokenRe = /\(((?:\\.|[^\\()])*)\)\s*Tj|<([0-9a-fA-F\s]+)>\s*Tj|\[([\s\S]*?)\]\s*TJ/g
    let m: RegExpExecArray | null
    while ((m = tokenRe.exec(block)) !== null) {
      if (m[1] !== undefined) {
        parts.push(unescapePdfLiteral(m[1]))
      } else if (m[2] !== undefined) {
        parts.push(decodePdfHex(m[2]))
      } else if (m[3] !== undefined) {
        const innerRe = /\(((?:\\.|[^\\()])*)\)|<([0-9a-fA-F\s]+)>/g
        let inner: RegExpExecArray | null
        while ((inner = innerRe.exec(m[3])) !== null) {
          if (inner[1] !== undefined) parts.push(unescapePdfLiteral(inner[1]))
          else if (inner[2] !== undefined) parts.push(decodePdfHex(inner[2]))
        }
      }
    }
    const line = parts.join('').replace(/[\x00-\x08\x0b\x0c\x0e-\x1f]/g, '').trim()
    if (line) chunks.push(line)
  }
  return chunks.join('\n')
}

export async function extractPdfText(bytes: Uint8Array): Promise<string> {
  const buf = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  const latin1 = buf.toString('latin1')
  const texts: string[] = []

  // Extract both uncompressed text operators and FlateDecode streams
  const rawInline = extractTextFromPdfStream(latin1)
  if (rawInline) texts.push(rawInline)

  const streamRe = /stream\r?\n([\s\S]*?)\r?\nendstream/g
  let match: RegExpExecArray | null
  while ((match = streamRe.exec(latin1)) !== null) {
    const streamStart = match.index + match[0].indexOf(match[1])
    const streamBytes = buf.subarray(streamStart, streamStart + match[1].length)
    try {
      const inflated = zlib.inflateSync(streamBytes).toString('latin1')
      const extracted = extractTextFromPdfStream(inflated)
      if (extracted) texts.push(extracted)
    } catch {
      // non-FlateDecode or image stream; skip
    }
  }

  const combined = [...new Set(texts)].join('\n\n').trim()
  if (!combined) {
    throw new ResumeImportError(
      'PDF_NO_TEXT',
      'PDF 未能提取到可读文字（可能是扫描件或特殊字库），建议导出为 Markdown/DOCX 或截图后以图片导入'
    )
  }
  return combined
}

export function assertResumeFilesAcceptable(files: Array<{ name: string; bytes: Uint8Array }>) {
  if (!files.length) throw new ResumeImportError('NO_FILES', '请选择要解析的文件')
  if (files.length > MAX_IMPORT_FILE_COUNT) {
    throw new ResumeImportError('TOO_MANY_FILES', `一次最多导入 ${MAX_IMPORT_FILE_COUNT} 个文件`)
  }
  for (const file of files) {
    if (!isSupportedResumeFile(file.name)) {
      throw new ResumeImportError(
        'UNSUPPORTED_FILE',
        `不支持的文件类型：${file.name}（支持 PDF、DOCX、PPTX、TXT、Markdown、PNG、JPEG、WEBP）`
      )
    }
    if (file.bytes.byteLength > MAX_IMPORT_FILE_SIZE) {
      throw new ResumeImportError('FILE_TOO_LARGE', `文件过大（上限 20MB）：${file.name}`)
    }
  }
}

export function truncateImportText(texts: Array<{ name: string; text: string }>) {
  let total = 0
  const result: Array<{ name: string; text: string }> = []
  let truncated = false
  for (const item of texts) {
    const remaining = MAX_IMPORT_TEXT_CHARS - total
    if (remaining <= 0) {
      truncated = true
      break
    }
    const text = item.text.slice(0, remaining)
    if (text.length < item.text.length) truncated = true
    result.push({ name: item.name, text })
    total += text.length
  }
  return { texts: result, truncated }
}
