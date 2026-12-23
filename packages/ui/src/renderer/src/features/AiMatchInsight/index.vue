<template>
  <ElTooltip v-if="visible" placement="top" :show-after="200">
    <template #content>
      <div class="ai-insight-tooltip">{{ insightText }}</div>
    </template>
    <ElTag size="small" :type="tagType" class="ai-match-insight-tag">
      <span class="ai-insight-label">
        AI匹配度：{{ scoreText }}<QuestionFilled class="ai-insight-icon" />
      </span>
    </ElTag>
  </ElTooltip>
</template>

<script setup lang="ts">
import { computed } from 'vue'
import { ElTag, ElTooltip } from 'element-plus'
import { QuestionFilled } from '@element-plus/icons-vue'

const props = defineProps<{
  score?: number | null
  status?: string | null
  explain?: string | null
  reason?: string | null
}>()

const visible = computed(
  () =>
    (typeof props.score === 'number' && props.score >= 0) ||
    Boolean(props.explain) ||
    Boolean(props.reason)
)

const scoreText = computed(() =>
  typeof props.score === 'number' && props.score >= 0 ? `${props.score}%` : '未知'
)

const tagType = computed(() => {
  if (props.status === 'mismatch') return 'danger'
  if (typeof props.score === 'number' && props.score >= 75) return 'success'
  if (typeof props.score === 'number' && props.score >= 50) return 'warning'
  return 'info'
})

const insightText = computed(() => {
  const lines: string[] = []
  if (props.explain) lines.push(`见解：${props.explain}`)
  if (props.reason) lines.push(`理由：${props.reason}`)
  return lines.length ? lines.join('\n') : '本次 AI 判定未保存详细理由'
})
</script>

<style scoped>
.ai-match-insight-tag {
  margin: 0 0 0 6px;
}
.ai-insight-label {
  display: inline-flex;
  align-items: center;
  gap: 2px;
}
.ai-insight-icon {
  width: 1em;
  height: 1em;
}
.ai-insight-tooltip {
  max-width: 420px;
  white-space: pre-wrap;
  line-height: 1.6;
  font-size: 12px;
}
</style>
