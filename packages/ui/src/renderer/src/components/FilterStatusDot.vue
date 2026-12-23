<template>
  <span
    class="filter-status-dot"
    :class="`is-${status}`"
    :data-status="status"
    :data-testid="testId"
    role="button"
    tabindex="0"
    :aria-label="ariaLabel"
    :title="hint"
    @dblclick.stop="emit('reset')"
    @keydown.enter.prevent="emit('reset')"
  />
</template>

<script setup lang="ts">
import { computed } from 'vue'

type FilterStatus = 'idle' | 'active' | 'error'

const props = withDefaults(
  defineProps<{
    status?: FilterStatus
    label?: string
    testId?: string
    resetHint?: string
  }>(),
  { status: 'idle', label: '', testId: undefined, resetHint: '双击清空此项' }
)

const emit = defineEmits<{ reset: [] }>()

const statusText = computed(
  () =>
    ({
      idle: '未设置，不作为筛选条件',
      active: '生效中',
      error: '有误，需要修正'
    })[props.status]
)

const hint = computed(() => `${statusText.value}（${props.resetHint}）`)
const ariaLabel = computed(() => `${props.label || '筛选条件'}：${statusText.value}`)
</script>

<style scoped>
.filter-status-dot {
  display: inline-block;
  width: 9px;
  height: 9px;
  margin-right: 6px;
  vertical-align: middle;
  border-radius: 50%;
  background-color: #c0c4cc;
  cursor: pointer;
  flex-shrink: 0;
  transition: background-color 0.15s ease, box-shadow 0.15s ease;
}
.filter-status-dot:hover {
  box-shadow: 0 0 0 3px rgb(0 0 0 / 8%);
}
.filter-status-dot:focus-visible {
  outline: 2px solid var(--el-color-primary);
  outline-offset: 2px;
}
.filter-status-dot.is-active {
  background-color: #67c23a;
}
.filter-status-dot.is-error {
  background-color: #f56c6c;
}
</style>
