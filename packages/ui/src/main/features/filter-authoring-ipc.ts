import { ipcMain } from 'electron'
import { completes, completesStream } from '@geekgeekrun/utils/gpt-request.mjs'
import { readConfigFile } from '@geekgeekrun/geek-auto-start-chat-with-boss/runtime-file-utils.mjs'
import {
  buildFilterExplanationMessages,
  pickFilterExplanationConfig
} from '@geekgeekrun/geek-auto-start-chat-with-boss/filter-explainer.mjs'
import {
  buildSearchConditionGenerationMessages,
  parseAndNormalizeSearchGeneration
} from '@geekgeekrun/geek-auto-start-chat-with-boss/search-condition-generator.mjs'
import { completionOptions, pickModel } from '../../common/model-config.mjs'
import { recordGptCompletionRequest, RequestSceneEnum } from './llm-request-log'

export const EXPLAIN_FILTERS_CHANNEL = 'filter-authoring:explain-filters'
export const EXPLAIN_CHUNK_CHANNEL = 'filter-authoring:explain-chunk'
export const GENERATE_SEARCH_CHANNEL = 'filter-authoring:generate-search-conditions'

async function safeLog(record: Record<string, unknown>) {
  try {
    await recordGptCompletionRequest(record)
  } catch {
    // ignore logging failure
  }
}

function handleIdempotent(channel: string, fn: Parameters<typeof ipcMain.handle>[1]) {
  ipcMain.removeHandler(channel)
  ipcMain.handle(channel, fn)
}

export function registerFilterAuthoringIpc(): void {
  handleIdempotent(
    EXPLAIN_FILTERS_CHANNEL,
    async (
      event,
      payload: { config?: Record<string, unknown>; requestId?: string } = {}
    ) => {
      const llmList = readConfigFile('llm.json')
      const config = pickModel(llmList, new Set())
      if (!config) throw new Error('LLM_CONFIG_MISSING')

      const safeConfig = pickFilterExplanationConfig(payload.config ?? {})
      const messages = buildFilterExplanationMessages(safeConfig)
      const requestId = String(payload.requestId ?? '')
      const startedAt = new Date()

      try {
        const result = await completesStream(
          completionOptions(config),
          messages,
          { maxTokens: 4096, temperature: 0.2 },
          (delta) => {
            if (!event.sender.isDestroyed()) {
              event.sender.send(EXPLAIN_CHUNK_CHANNEL, {
                requestId,
                type: delta.type,
                delta: delta.delta
              })
            }
          }
        )
        await safeLog({
          providerCompleteApiUrl: config.providerCompleteApiUrl,
          model: config.model,
          providerApiSecret: config.providerApiSecret,
          requestStartTime: startedAt,
          requestEndTime: new Date(),
          hasError: false,
          errorMessage: '',
          requestScene: RequestSceneEnum.testing
        })
        if (!result.content.trim()) {
          if (result.finishReason === 'length') throw new Error('EMPTY_EXPLANATION_LENGTH')
          if (result.reasoning.trim()) throw new Error('EMPTY_EXPLANATION_REASONING_ONLY')
          throw new Error('EMPTY_EXPLANATION')
        }
        return {
          explanation: result.content,
          reasoning: result.reasoning,
          finishReason: result.finishReason
        }
      } catch (err) {
        await safeLog({
          providerCompleteApiUrl: config.providerCompleteApiUrl,
          model: config.model,
          providerApiSecret: config.providerApiSecret,
          requestStartTime: startedAt,
          requestEndTime: new Date(),
          hasError: true,
          errorMessage: err instanceof Error ? err.message : String(err),
          requestScene: RequestSceneEnum.testing
        })
        throw err
      }
    }
  )

  handleIdempotent(
    GENERATE_SEARCH_CHANNEL,
    async (
      _event,
      payload: { userIntent?: string; currentForm?: Record<string, unknown> } = {}
    ) => {
      const llmList = readConfigFile('llm.json')
      const config = pickModel(llmList, new Set())
      if (!config) throw new Error('LLM_CONFIG_MISSING')

      const messages = buildSearchConditionGenerationMessages({
        userIntent: payload.userIntent,
        currentForm: payload.currentForm
      })
      const startedAt = new Date()
      try {
        const completion = await completes(completionOptions(config), messages, {
          maxTokens: 2048,
          temperature: 0.2
        })
        await safeLog({
          providerCompleteApiUrl: config.providerCompleteApiUrl,
          model: config.model,
          providerApiSecret: config.providerApiSecret,
          requestStartTime: startedAt,
          requestEndTime: new Date(),
          hasError: false,
          errorMessage: '',
          completionTokens: completion.usage?.completion_tokens ?? null,
          promptTokens: completion.usage?.prompt_tokens ?? null,
          totalTokens: completion.usage?.total_tokens ?? null,
          requestScene: RequestSceneEnum.testing
        })
        if (completion?.choices?.[0]?.finish_reason === 'length') {
          throw new Error('模型输出被截断（达到最大 token 上限），请精简描述后重试')
        }
        return parseAndNormalizeSearchGeneration(completion?.choices?.[0]?.message?.content)
      } catch (err) {
        await safeLog({
          providerCompleteApiUrl: config.providerCompleteApiUrl,
          model: config.model,
          providerApiSecret: config.providerApiSecret,
          requestStartTime: startedAt,
          requestEndTime: new Date(),
          hasError: true,
          errorMessage: err instanceof Error ? err.message : String(err),
          requestScene: RequestSceneEnum.testing
        })
        throw err
      }
    }
  )
}
