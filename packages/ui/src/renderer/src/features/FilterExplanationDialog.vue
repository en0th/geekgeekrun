<template>
  <el-dialog
    :model-value="modelValue"
    :close-on-click-modal="false"
    title="AI 筛选条件解读"
    width="760px"
    @update:model-value="emit('update:modelValue', $event)"
  >
    <div v-loading="loading && !explanation && !reasoning" class="filter-explanation__body">
      <details
        v-if="reasoning.trim()"
        ref="reasoningDetailsRef"
        class="filter-explanation__reasoning"
        open
      >
        <summary
          class="filter-explanation__reasoning-summary"
          @click="userToggledReasoning = true"
        >
          深度思考过程（{{ reasoningDone ? '已完成' : '思考中…' }}）
        </summary>
        <pre class="filter-explanation__reasoning-body">{{ reasoning }}</pre>
      </details>

      <el-alert v-if="error" type="error" :closable="false" :title="error" show-icon>
        <el-button size="small" class="mt8px" @click="requestExplanation">重试</el-button>
      </el-alert>

      <pre v-else-if="explanation" class="filter-explanation__text">{{ explanation }}<span
        v-if="loading"
        class="filter-explanation__caret"
        aria-hidden="true"
      /></pre>

      <div v-else-if="!loading" class="filter-explanation__empty">暂无可展示的解读结果</div>
    </div>

    <div class="filter-explanation__note">
      解读仅读取当前筛选条件（不含登录凭证与密钥），不会修改或保存任何配置。示例职位为模型说明性构造，不代表实时职位。
    </div>

    <template #footer>
      <el-button :disabled="loading" @click="requestExplanation">重新解读</el-button>
      <el-button type="primary" @click="emit('update:modelValue', false)">关闭</el-button>
    </template>
  </el-dialog>
</template>

<script setup lang="ts">
import { onBeforeUnmount, ref, watch } from 'vue'
import { ElAlert, ElButton, ElDialog } from 'element-plus'
import { pickFilterExplanationConfig } from '@geekgeekrun/geek-auto-start-chat-with-boss/filter-explainer.mjs'

const props = defineProps<{
  modelValue: boolean
  form: Record<string, unknown>
}>()

const emit = defineEmits<{
  (event: 'update:modelValue', value: boolean): void
}>()

const loading = ref(false)
const explanation = ref('')
const reasoning = ref('')
const reasoningDone = ref(false)
const error = ref('')
const userToggledReasoning = ref(false)
const reasoningDetailsRef = ref<HTMLDetailsElement | null>(null)
let currentRequestId = ''
let collapseTimer: ReturnType<typeof setTimeout> | null = null

function clearCollapseTimer() {
  if (collapseTimer) {
    clearTimeout(collapseTimer)
    collapseTimer = null
  }
}

function scheduleCollapseReasoning() {
  clearCollapseTimer()
  collapseTimer = setTimeout(() => {
    collapseTimer = null
    if (!userToggledReasoning.value && reasoningDetailsRef.value && reasoning.value.trim()) {
      reasoningDetailsRef.value.open = false
    }
  }, 400)
}

const unlistenChunk = window.electron.ipcRenderer.on(
  'filter-authoring:explain-chunk',
  (_ev, chunk: { requestId?: string; type?: string; delta?: string }) => {
    if (!chunk || chunk.requestId !== currentRequestId || !loading.value) return
    if (chunk.type === 'reasoning') {
      reasoning.value += String(chunk.delta ?? '')
    } else if (chunk.type === 'content') {
      if (!reasoningDone.value && reasoning.value.trim()) {
        reasoningDone.value = true
        scheduleCollapseReasoning()
      }
      explanation.value += String(chunk.delta ?? '')
    }
  }
)

onBeforeUnmount(() => {
  unlistenChunk()
  clearCollapseTimer()
})

function formatError(msg: string): string {
  if (msg.includes('LLM_CONFIG_MISSING')) {
    return '未找到可用的 AI 模型配置，请先在「设置 → AI 模型」中配置并启用模型。'
  }
  if (msg.includes('EMPTY_EXPLANATION_LENGTH')) {
    return '模型输出因达到 token 上限被截断，建议关闭深度思考或换用非推理模型后重试。'
  }
  if (msg.includes('EMPTY_EXPLANATION_REASONING_ONLY')) {
    return '模型仅输出了思考过程，未给出最终解读，请重试或换用模型。'
  }
  return `解读失败：${msg}`
}

async function requestExplanation() {
  if (loading.value) return
  loading.value = true
  error.value = ''
  explanation.value = ''
  reasoning.value = ''
  reasoningDone.value = false
  userToggledReasoning.value = false
  clearCollapseTimer()
  if (reasoningDetailsRef.value) reasoningDetailsRef.value.open = true
  currentRequestId = `explain-${Date.now()}-${Math.random().toString(16).slice(2)}`

  try {
    const plainConfig = JSON.parse(JSON.stringify(pickFilterExplanationConfig(props.form)))
    const res = (await window.electron.ipcRenderer.invoke('filter-authoring:explain-filters', {
      config: plainConfig,
      requestId: currentRequestId
    })) as { explanation?: string; reasoning?: string }
    if (res?.explanation) explanation.value = res.explanation
    if (res?.reasoning && !reasoning.value) reasoning.value = res.reasoning
    if (reasoning.value.trim()) {
      reasoningDone.value = true
      scheduleCollapseReasoning()
    }
  } catch (err) {
    error.value = formatError(err instanceof Error ? err.message : String(err))
  } finally {
    loading.value = false
  }
}

watch(
  () => props.modelValue,
  (visible) => {
    if (visible) void requestExplanation()
  },
  { immediate: true }
)
</script>

<style scoped>
.filter-explanation__body {
  min-height: 140px;
}
.filter-explanation__reasoning {
  margin: 0 0 12px;
  padding: 8px 12px;
  border-left: 3px solid var(--el-border-color);
  background: var(--el-fill-color-light);
  border-radius: 4px;
  font-size: 12px;
}
.filter-explanation__reasoning-summary {
  cursor: pointer;
  font-weight: 600;
  color: var(--el-text-color-secondary);
}
.filter-explanation__reasoning-body {
  margin: 6px 0 0;
  max-height: 180px;
  overflow: auto;
  white-space: pre-wrap;
  word-break: break-word;
  font-family: inherit;
  color: var(--el-text-color-secondary);
}
.filter-explanation__text {
  margin: 0;
  max-height: 55vh;
  overflow: auto;
  white-space: pre-wrap;
  word-break: break-word;
  font-family: inherit;
  font-size: 13px;
  line-height: 1.7;
}
.filter-explanation__caret {
  display: inline-block;
  width: 6px;
  height: 14px;
  margin-left: 2px;
  vertical-align: text-bottom;
  background: var(--el-color-primary);
}
.filter-explanation__empty {
  color: var(--el-text-color-secondary);
  padding: 20px 0;
  text-align: center;
}
.filter-explanation__note {
  margin-top: 12px;
  font-size: 12px;
  color: var(--el-text-color-secondary);
  line-height: 1.6;
}
</style>
