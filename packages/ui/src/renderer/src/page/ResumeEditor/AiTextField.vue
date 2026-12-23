<template>
  <div class="ai-text-field">
    <div class="ai-text-field__head">
      <span class="ai-text-field__label">{{ fieldLabel }}</span>
      <div class="ai-text-field__toolbar">
        <span class="ai-text-field__badge">AI</span>
        <el-tooltip content="调用本地配置的 AI 模型改写此字段（自动剔除隐私字段与敏感信息）" placement="top">
          <span class="ai-text-field__hint">?</span>
        </el-tooltip>
        <el-button
          v-for="item in fixedActions"
          :key="item.action"
          link
          size="small"
          :disabled="!canUse"
          @click="startFixed(item.action)"
          >{{ item.label }}</el-button
        >
        <el-button link size="small" :disabled="!canUse" @click="startCustom">AI 编辑</el-button>
      </div>
    </div>
    <el-input
      :model-value="modelValue"
      type="textarea"
      :autosize="{ minRows: 4, maxRows: 8 }"
      :disabled="loading"
      :placeholder="placeholder"
      @update:model-value="(value) => emit('update:modelValue', value)"
    />
    <el-dialog
      v-model="dialogVisible"
      :title="dialogTitle"
      width="640px"
      append-to-body
      :close-on-click-modal="false"
    >
      <div v-if="mode === 'custom'" class="ai-text-field__custom">
        <div class="ai-text-field__custom-label">改写要求</div>
        <el-input
          v-model="instruction"
          maxlength="200"
          placeholder="例如：突出量化成果、语气更正式"
          :disabled="loading"
        />
      </div>
      <div v-if="loading" class="ai-text-field__loading">正在调用大模型生成…</div>
      <el-alert v-else-if="error" type="error" :closable="false" :title="error" show-icon />
      <template v-else-if="result">
        <div class="ai-text-field__result-label">生成结果（{{ result.length }} 字）</div>
        <el-input
          :model-value="result"
          type="textarea"
          readonly
          :autosize="{ minRows: 6, maxRows: 14 }"
        />
      </template>
      <div v-else class="ai-text-field__empty">填写要求后点击「生成」。</div>
      <template #footer>
        <el-button @click="dialogVisible = false">取消</el-button>
        <template v-if="mode === 'custom' && !result">
          <el-button
            type="primary"
            :disabled="!instruction.trim()"
            :loading="loading"
            @click="generate"
            >生成</el-button
          >
        </template>
        <template v-else>
          <el-button :loading="loading" @click="generate">重新生成</el-button>
          <el-button type="primary" :disabled="!result || loading" @click="apply">应用</el-button>
        </template>
      </template>
    </el-dialog>
  </div>
</template>

<script lang="ts" setup>
import { computed, ref } from 'vue'
import { ElAlert, ElButton, ElDialog, ElInput, ElTooltip } from 'element-plus'
import {
  RESUME_FIELD_EDIT_ACTION_LABELS,
  buildFieldEditMessages
} from '@geekgeekrun/geek-auto-start-chat-with-boss/resume-field-edit.mjs'

const props = defineProps<{
  modelValue: string
  fieldLabel: string
  placeholder?: string
  context?: Record<string, string>
}>()

const emit = defineEmits<{
  (event: 'update:modelValue', value: string): void
}>()

const fixedActions = [
  { action: 'polish', label: RESUME_FIELD_EDIT_ACTION_LABELS.polish },
  { action: 'simplify', label: RESUME_FIELD_EDIT_ACTION_LABELS.simplify },
  { action: 'expand', label: RESUME_FIELD_EDIT_ACTION_LABELS.expand },
  { action: 'summarize', label: RESUME_FIELD_EDIT_ACTION_LABELS.summarize }
]

const dialogVisible = ref(false)
const mode = ref<'fixed' | 'custom'>('fixed')
const action = ref('polish')
const instruction = ref('')
const loading = ref(false)
const result = ref('')
const error = ref('')

const canUse = computed(() => !loading.value && String(props.modelValue ?? '').trim() !== '')
const dialogTitle = computed(
  () => `AI ${RESUME_FIELD_EDIT_ACTION_LABELS[action.value] ?? ''}：${props.fieldLabel}`
)

function resetState() {
  result.value = ''
  error.value = ''
  instruction.value = ''
}

function startFixed(nextAction: string) {
  mode.value = 'fixed'
  action.value = nextAction
  resetState()
  dialogVisible.value = true
  void generate()
}

function startCustom() {
  mode.value = 'custom'
  action.value = 'custom'
  resetState()
  dialogVisible.value = true
}

function mapError(err: unknown): string {
  const message = err instanceof Error ? err.message : String(err)
  if (message.includes('LLM_CONFIG_MISSING')) {
    return '未找到可用的 AI 模型配置，请先在「设置 → AI 模型」中配置并启用模型。'
  }
  if (message.includes('EMPTY_TEXT')) return '请先填写内容'
  if (message.includes('EMPTY_RESULT')) return '模型返回为空，请重试或调整要求'
  if (message.includes('CUSTOM_INSTRUCTION_REQUIRED')) return '请填写改写要求'
  return `生成失败：${message}`
}

async function generate() {
  if (loading.value) return
  const text = String(props.modelValue ?? '').trim()
  if (!text) return
  if (mode.value === 'custom' && !instruction.value.trim()) return
  loading.value = true
  result.value = ''
  error.value = ''
  try {
    buildFieldEditMessages({
      action: action.value,
      fieldLabel: props.fieldLabel,
      text,
      instruction: instruction.value,
      context: props.context
    })
    const response = (await electron.ipcRenderer.invoke('resume-editor:edit-field', {
      action: action.value,
      fieldLabel: props.fieldLabel,
      text,
      instruction: instruction.value,
      context: props.context
    })) as { text?: string }
    result.value = response?.text ?? ''
    if (!result.value) error.value = '模型返回为空，请重试或调整要求'
  } catch (err) {
    error.value = mapError(err)
  } finally {
    loading.value = false
  }
}

function apply() {
  if (!result.value) return
  emit('update:modelValue', result.value)
  dialogVisible.value = false
}
</script>

<style lang="scss" scoped>
.ai-text-field {
  width: 100%;

  .ai-text-field__head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    margin-bottom: 4px;
  }

  .ai-text-field__label {
    font-size: 13px;
    line-height: 22px;
    color: var(--el-text-color-regular);
    font-weight: 500;
  }

  .ai-text-field__toolbar {
    display: flex;
    align-items: center;
    gap: 4px;
  }

  .ai-text-field__badge {
    font-size: 11px;
    font-weight: 600;
    color: var(--el-color-primary);
  }

  .ai-text-field__hint {
    font-size: 11px;
    color: var(--el-text-color-secondary);
    cursor: help;
    margin-right: 4px;
  }

  .ai-text-field__custom {
    margin-bottom: 12px;
  }

  .ai-text-field__custom-label,
  .ai-text-field__result-label {
    margin-bottom: 6px;
    font-size: 13px;
    color: var(--el-text-color-secondary);
  }

  .ai-text-field__loading,
  .ai-text-field__empty {
    color: var(--el-text-color-secondary);
    padding: 24px 0;
    text-align: center;
  }
}
</style>
