<template>
  <el-dialog
    :model-value="modelValue"
    :close-on-click-modal="false"
    title="AI 生成搜索词与筛选条件"
    width="680px"
    @update:model-value="emit('update:modelValue', $event)"
  >
    <p class="ai-gen__hint">
      用一句话描述你的求职目标，或直接基于当前已填条件生成可搜索的 BOSS 关键词组合与结构化筛选建议。
    </p>
    <el-input
      v-model="userIntent"
      type="textarea"
      :autosize="{ minRows: 3, maxRows: 5 }"
      placeholder="例如：我想在上海或杭州找 3-5 年经验的前端或全栈开发，月薪 25k-45k，不要外包和驻场"
      :disabled="loading"
    />
    <div class="ai-gen__toolbar">
      <el-button type="primary" :loading="loading" @click="generate">
        {{ userIntent.trim() ? '根据描述生成' : '根据当前筛选条件生成' }}
      </el-button>
    </div>

    <el-alert v-if="error" type="error" :closable="false" :title="error" show-icon class="mt12px" />

    <div v-if="result" class="ai-gen__preview">
      <p v-if="result.summary" class="ai-gen__summary">{{ result.summary }}</p>
      <dl class="ai-gen__list">
        <template v-if="result.searchKeywords.length">
          <dt>建议搜索词</dt>
          <dd>
            <el-tag v-for="kw in result.searchKeywords" :key="kw" size="small" class="mr6px mb4px">
              {{ kw }}
            </el-tag>
          </dd>
        </template>
        <template v-if="result.titles.length">
          <dt>岗位名称词</dt>
          <dd>{{ result.titles.join('、') }}</dd>
        </template>
        <template v-if="result.cities.length">
          <dt>期望城市</dt>
          <dd>{{ result.cities.join('、') }}</dd>
        </template>
        <template v-if="result.experience.length">
          <dt>经验要求</dt>
          <dd>{{ result.experience.join('、') }}</dd>
        </template>
        <template v-if="result.excludedWords.length">
          <dt>岗位屏蔽词</dt>
          <dd>{{ result.excludedWords.join('、') }}</dd>
        </template>
        <template v-if="result.salary">
          <dt>薪资建议</dt>
          <dd>
            {{ result.salary.low ?? '不限' }} - {{ result.salary.high ?? '不限' }}
            （{{ unitLabels[result.salary.unit] }}）
          </dd>
        </template>
      </dl>
    </div>

    <template #footer>
      <el-button @click="emit('update:modelValue', false)">取消</el-button>
      <el-button type="primary" :disabled="!result" @click="apply">
        应用到搜索词与当前草稿
      </el-button>
    </template>
  </el-dialog>
</template>

<script setup lang="ts">
import { ref } from 'vue'
import { ElAlert, ElButton, ElDialog, ElInput, ElTag } from 'element-plus'
import { pickFilterExplanationConfig } from '@geekgeekrun/geek-auto-start-chat-with-boss/filter-explainer.mjs'

interface GeneratedResult {
  searchKeywords: string[]
  titles: string[]
  cities: string[]
  experience: string[]
  excludedWords: string[]
  salary: { unit: 'month' | 'year' | 'day' | 'hour'; low: number | null; high: number | null } | null
  summary: string
}

const props = defineProps<{
  modelValue: boolean
  form: Record<string, unknown>
}>()

const emit = defineEmits<{
  (event: 'update:modelValue', value: boolean): void
  (event: 'apply', result: GeneratedResult): void
}>()

const unitLabels: Record<string, string> = {
  month: '元/月',
  year: '万元/年',
  day: '元/天',
  hour: '元/小时'
}

const userIntent = ref('')
const loading = ref(false)
const error = ref('')
const result = ref<GeneratedResult | null>(null)

async function generate() {
  if (loading.value) return
  loading.value = true
  error.value = ''
  result.value = null
  try {
    const currentForm = JSON.parse(JSON.stringify(pickFilterExplanationConfig(props.form)))
    result.value = (await window.electron.ipcRenderer.invoke(
      'filter-authoring:generate-search-conditions',
      {
        userIntent: userIntent.value.trim(),
        currentForm
      }
    )) as GeneratedResult
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err)
    error.value = msg.includes('LLM_CONFIG_MISSING')
      ? '未找到可用的 AI 模型配置，请先在「设置 → AI 模型」中配置并启用模型。'
      : `生成失败：${msg}`
  } finally {
    loading.value = false
  }
}

function apply() {
  if (!result.value) return
  emit('apply', result.value)
  emit('update:modelValue', false)
}
</script>

<style scoped>
.ai-gen__hint {
  margin: 0 0 10px;
  font-size: 13px;
  color: var(--el-text-color-secondary);
  line-height: 1.6;
}
.ai-gen__toolbar {
  margin-top: 10px;
  display: flex;
  justify-content: flex-end;
}
.ai-gen__preview {
  margin-top: 14px;
  padding: 12px 14px;
  border-radius: 8px;
  border: 1px solid var(--el-border-color-light);
  background: var(--el-fill-color-lighter);
}
.ai-gen__summary {
  margin: 0 0 10px;
  font-size: 13px;
  font-weight: 500;
}
.ai-gen__list {
  display: grid;
  grid-template-columns: 96px 1fr;
  gap: 8px 12px;
  margin: 0;
  font-size: 13px;
}
.ai-gen__list dt {
  color: var(--el-text-color-secondary);
}
.ai-gen__list dd {
  margin: 0;
}
</style>
