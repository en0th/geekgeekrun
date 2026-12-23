import { ipcMain, nativeImage } from 'electron'
import { completes } from '@geekgeekrun/utils/gpt-request.mjs'
import { readConfigFile } from '@geekgeekrun/geek-auto-start-chat-with-boss/runtime-file-utils.mjs'
import {
  buildFieldEditMessages,
  normalizeFieldEditResult
} from '@geekgeekrun/geek-auto-start-chat-with-boss/resume-field-edit.mjs'
import {
  RESUME_IMPORT_MAX_ATTEMPTS,
  RESUME_IMPORT_MAX_TOKENS,
  RESUME_IMPORT_TEMPERATURE,
  buildResumeImportMessages,
  normalizeImportedResume
} from '@geekgeekrun/geek-auto-start-chat-with-boss/resume-import.mjs'
import { completionOptions, pickModel } from '../../common/model-config.mjs'
import {
  MAX_RESUME_COUNT,
  createResumeEntry,
  type ResumeEntry
} from '../../common/utils/resume'
import { resumeAliasFromFileName } from '../../common/utils/resume-import'
import { recordGptCompletionRequest, RequestSceneEnum } from './llm-request-log'
import {
  deleteResume,
  readResumeFileSafe,
  renameResume,
  saveAllResumes,
  saveResumeEntry,
  setResumeEnabled
} from './resume-library'
import {
  ResumeImportError,
  assertResumeFilesAcceptable,
  decodeTextFile,
  extensionOf,
  extractDocxText,
  extractPdfText,
  extractPptxText,
  isImageResumeFile,
  truncateImportText
} from './resume-import-extract'

const IMAGE_MAX_EDGE = 1600
const FIELD_EDIT_MAX_ATTEMPTS = 2

function toImageDataUrl(bytes: Uint8Array): string {
  const image = nativeImage.createFromBuffer(Buffer.from(bytes))
  if (image.isEmpty()) {
    throw new ResumeImportError('IMAGE_INVALID', '无法识别图片内容')
  }
  const { width, height } = image.getSize()
  const longest = Math.max(width, height)
  const resized =
    longest > IMAGE_MAX_EDGE
      ? image.resize({
          width: Math.round((width * IMAGE_MAX_EDGE) / longest),
          height: Math.round((height * IMAGE_MAX_EDGE) / longest)
        })
      : image
  return `data:image/png;base64,${resized.toPNG().toString('base64')}`
}

async function safeRecordLlm(record: Record<string, unknown>): Promise<void> {
  try {
    await recordGptCompletionRequest(record)
  } catch (err) {
    console.log('CANNOT_SAVE_LLM_COMPLETION_LOG', err)
  }
}

async function callConfiguredLlm(
  messages: Array<{ role: string; content: unknown }>,
  options: { maxTokens: number; temperature: number; requestScene: RequestSceneEnum; maxAttempts: number }
) {
  const llmConfigList = readConfigFile('llm.json')
  const blocked = new Set<string>()
  let lastError: unknown = new Error('LLM_CONFIG_MISSING')

  for (let attempt = 0; attempt < options.maxAttempts; attempt += 1) {
    const config = pickModel(llmConfigList, blocked) || pickModel(llmConfigList, new Set())
    if (!config) {
      throw new Error('LLM_CONFIG_MISSING')
    }
    const record: Record<string, unknown> = {
      providerCompleteApiUrl: config.providerCompleteApiUrl,
      model: config.model,
      providerApiSecret: config.providerApiSecret,
      requestStartTime: new Date(),
      requestEndTime: null,
      hasError: false,
      errorMessage: '',
      requestScene: options.requestScene
    }
    try {
      const completion = await completes(completionOptions(config), messages, {
        maxTokens: options.maxTokens,
        temperature: options.temperature
      })
      Object.assign(record, {
        completionTokens: completion.usage?.completion_tokens ?? null,
        promptCacheHitTokens: completion.usage?.prompt_cache_hit_tokens ?? null,
        promptCacheMissTokens: completion.usage?.prompt_cache_miss_tokens ?? null,
        promptTokens: completion.usage?.prompt_tokens ?? null,
        totalTokens: completion.usage?.total_tokens ?? null,
        requestEndTime: new Date()
      })
      await safeRecordLlm(record)
      return { completion, model: config.model }
    } catch (err) {
      lastError = err
      blocked.add(config.id)
      record.hasError = true
      record.errorMessage = err instanceof Error ? err.message : String(err)
      record.requestEndTime = new Date()
      await safeRecordLlm(record)
    }
  }
  throw lastError
}

function handleIdempotent(channel: string, handler: Parameters<typeof ipcMain.handle>[1]) {
  ipcMain.removeHandler(channel)
  ipcMain.handle(channel, handler)
}

export function registerResumeEditorIpc(): void {
  handleIdempotent('resume-library:list', () => readResumeFileSafe())

  handleIdempotent('resume-library:save-entry', (_ev, entry: ResumeEntry) =>
    saveResumeEntry(entry)
  )

  handleIdempotent('resume-library:save-all', (_ev, entries: ResumeEntry[]) =>
    saveAllResumes(entries)
  )

  handleIdempotent('resume-library:set-enabled', (_ev, { id, enabled }: { id: string; enabled: boolean }) =>
    setResumeEnabled(id, enabled)
  )

  handleIdempotent('resume-library:rename', (_ev, { id, alias }: { id: string; alias: string }) =>
    renameResume(id, alias)
  )

  handleIdempotent('resume-library:delete', (_ev, { id }: { id: string }) =>
    deleteResume(id)
  )

  handleIdempotent(
    'resume-editor:edit-field',
    async (
      _ev,
      payload: {
        action?: string
        fieldLabel?: string
        text?: string
        instruction?: string
        context?: Record<string, string>
      } = {}
    ) => {
      const messages = buildFieldEditMessages({
        action: String(payload.action ?? ''),
        fieldLabel: String(payload.fieldLabel ?? ''),
        text: String(payload.text ?? ''),
        instruction: payload.instruction,
        context: payload.context
      })
      const { completion } = await callConfiguredLlm(messages, {
        maxTokens: 4096,
        temperature: 0.3,
        requestScene: RequestSceneEnum.resumeEditing,
        maxAttempts: FIELD_EDIT_MAX_ATTEMPTS
      })
      const text = normalizeFieldEditResult(completion?.choices?.[0]?.message?.content)
      return { text }
    }
  )

  handleIdempotent(
    'resume-editor:import-file',
    async (
      _ev,
      payload: { files?: Array<{ name: string; bytes: Uint8Array | number[] }> } = {}
    ) => {
      const existing = readResumeFileSafe()
      if (existing.length >= MAX_RESUME_COUNT) {
        throw new ResumeImportError('TOO_MANY_RESUMES', `最多保存 ${MAX_RESUME_COUNT} 份简历，请先删除不需要的简历`)
      }
      const files = (payload.files ?? []).map((f) => ({
        name: String(f?.name ?? ''),
        bytes: f?.bytes instanceof Uint8Array ? f.bytes : new Uint8Array(f?.bytes ?? [])
      }))
      assertResumeFilesAcceptable(files)

      const texts: Array<{ name: string; text: string }> = []
      const imageUrls: string[] = []
      const warnings: string[] = []

      for (const file of files) {
        const ext = extensionOf(file.name)
        if (ext === '.txt' || ext === '.md' || ext === '.markdown') {
          const text = decodeTextFile(file.bytes)
          if (text) texts.push({ name: file.name, text })
        } else if (ext === '.docx') {
          texts.push({ name: file.name, text: await extractDocxText(file.bytes) })
        } else if (ext === '.pptx') {
          texts.push({ name: file.name, text: await extractPptxText(file.bytes) })
        } else if (ext === '.pdf') {
          texts.push({ name: file.name, text: await extractPdfText(file.bytes) })
        } else if (isImageResumeFile(file.name)) {
          imageUrls.push(toImageDataUrl(file.bytes))
        }
      }

      if (!texts.length && !imageUrls.length) {
        throw new ResumeImportError('EMPTY_CONTENT', '文件中没有可解析的简历内容')
      }
      const { texts: trimmedTexts, truncated } = truncateImportText(texts)
      if (truncated) warnings.push('简历文本超过 60,000 字上限，已自动截断后部内容')

      const messages = buildResumeImportMessages({ texts: trimmedTexts, imageUrls })
      const { completion, model } = await callConfiguredLlm(messages, {
        maxTokens: RESUME_IMPORT_MAX_TOKENS,
        temperature: RESUME_IMPORT_TEMPERATURE,
        requestScene: RequestSceneEnum.resumeImport,
        maxAttempts: RESUME_IMPORT_MAX_ATTEMPTS
      })
      const content = normalizeImportedResume(completion?.choices?.[0]?.message?.content)
      const alias = resumeAliasFromFileName(files[0].name, `导入简历${existing.length + 1}`)
      const entry = createResumeEntry({
        alias,
        content,
        source: 'import',
        importMeta: {
          fileNames: files.map((f) => f.name),
          parsedAt: Date.now(),
          model
        }
      })
      const entries = saveResumeEntry(entry)
      return { entry, entries, warnings }
    }
  )
}
