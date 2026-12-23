<template>
  <button
    type="button"
    class="oobe-choice"
    :class="{ 'is-selected': selected, 'is-disabled': disabled }"
    :disabled="disabled"
    :aria-pressed="selected"
    @click="emit('select')"
  >
    <span class="oobe-choice__content">
      <span class="oobe-choice__title">
        {{ title }}
        <span v-if="badge" class="oobe-choice__badge">{{ badge }}</span>
      </span>
      <span class="oobe-choice__desc">{{ description }}</span>
    </span>
    <span class="oobe-choice__check" aria-hidden="true">
      <el-icon v-if="selected"><Check /></el-icon>
    </span>
  </button>
</template>

<script setup lang="ts">
import { ElIcon } from 'element-plus'
import { Check } from '@element-plus/icons-vue'

defineProps<{
  title: string
  description: string
  selected?: boolean
  disabled?: boolean
  badge?: string
}>()

const emit = defineEmits<{ select: [] }>()
</script>

<style scoped lang="scss">
.oobe-choice {
  width: 100%;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 14px 16px;
  border-radius: 10px;
  border: 1px solid var(--el-border-color);
  background: var(--el-bg-color, #fff);
  text-align: left;
  cursor: pointer;
  transition: border-color 0.15s, background-color 0.15s;

  &:hover:not(.is-disabled) {
    border-color: var(--el-color-primary-light-3);
  }

  &.is-selected {
    border-color: var(--el-color-primary);
    background: var(--el-color-primary-light-9);
  }

  &.is-disabled {
    opacity: 0.55;
    cursor: not-allowed;
  }
}

.oobe-choice__content {
  display: flex;
  flex-direction: column;
  gap: 4px;
  min-width: 0;
}

.oobe-choice__title {
  font-size: 14px;
  font-weight: 600;
  color: var(--el-text-color-primary);
  display: flex;
  align-items: center;
  gap: 8px;
}

.oobe-choice__badge {
  font-size: 11px;
  font-weight: 500;
  padding: 1px 6px;
  border-radius: 999px;
  color: var(--el-color-primary);
  background: var(--el-color-primary-light-8);
}

.oobe-choice__desc {
  font-size: 12px;
  line-height: 1.5;
  color: var(--el-text-color-secondary);
}

.oobe-choice__check {
  width: 22px;
  height: 22px;
  border-radius: 999px;
  border: 1px solid var(--el-border-color);
  display: inline-flex;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;
  color: #fff;

  .is-selected & {
    border-color: var(--el-color-primary);
    background: var(--el-color-primary);
  }
}
</style>
