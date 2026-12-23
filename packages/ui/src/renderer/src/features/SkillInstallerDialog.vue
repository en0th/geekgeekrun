<template>
  <el-dialog
    :model-value="modelValue"
    :close-on-click-modal="false"
    title="AI IDE / Agent 技能安装器（geekgeekrun-cli）"
    width="760px"
    @update:model-value="emit('update:modelValue', $event)"
  >
    <p class="skill-inst__desc">
      一键将 <strong>en0th/geekgeekrun</strong> 原生 <code>ggr</code> CLI 技能（版本 v{{ bundledVersion }}，零遥测、默认只收集）安装到本机已安装的 AI IDE 与 Agent 工具中。
    </p>

    <div class="skill-inst__bar">
      <el-button size="small" :loading="loading" @click="refreshScan">重新扫描本机工具</el-button>
      <el-button size="small" plain @click="selectDetected">全选已检测工具</el-button>
      <el-button size="small" plain @click="selectedIds = []">清空勾选</el-button>
    </div>

    <div v-loading="loading" class="skill-inst__grid">
      <label
        v-for="tool in tools"
        :key="tool.id"
        class="skill-inst__card"
        :class="{ 'is-selected': selectedIds.includes(tool.id), 'is-detected': tool.toolInstalled }"
      >
        <el-checkbox
          :model-value="selectedIds.includes(tool.id)"
          @update:model-value="(v) => toggleTool(tool.id, Boolean(v))"
        />
        <div class="skill-inst__info">
          <div class="skill-inst__title">
            <span>{{ tool.label }}</span>
            <el-tag v-if="tool.toolInstalled" size="small" type="success" effect="plain">
              已检测到
            </el-tag>
            <el-tag size="small" :type="statusTagType(tool.status)" effect="light">
              {{ statusLabel(tool.status, tool.installedVersion) }}
            </el-tag>
          </div>
          <div class="skill-inst__path" :title="tool.skillDir">{{ tool.skillDir }}</div>
        </div>
      </label>
    </div>

    <el-alert
      v-if="feedback"
      :type="feedback.type"
      :title="feedback.text"
      :closable="false"
      show-icon
      class="mt12px"
    />

    <template #footer>
      <div class="skill-inst__footer">
        <el-button
          type="danger"
          plain
          :disabled="!selectedInstalledCount || Boolean(busy)"
          :loading="busy === 'delete'"
          @click="handleDelete"
        >
          卸载所选（{{ selectedInstalledCount }}）
        </el-button>
        <div class="skill-inst__footer-right">
          <el-button @click="emit('update:modelValue', false)">关闭</el-button>
          <el-button
            type="primary"
            :disabled="!selectedIds.length || Boolean(busy)"
            :loading="busy === 'install'"
            @click="handleInstall"
          >
            安装 / 升级所选（{{ selectedIds.length }}）
          </el-button>
        </div>
      </div>
    </template>
  </el-dialog>
</template>

<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { ElAlert, ElButton, ElCheckbox, ElDialog, ElTag } from 'element-plus'

interface SkillToolScanItem {
  id: string
  label: string
  toolInstalled: boolean
  skillDir: string
  status: 'not-installed' | 'installed' | 'outdated' | 'appOutdated' | 'unknown'
  installedVersion: string | null
}

const props = defineProps<{ modelValue: boolean }>()
const emit = defineEmits<{ (event: 'update:modelValue', value: boolean): void }>()

const loading = ref(false)
const busy = ref<'' | 'install' | 'delete'>('')
const bundledVersion = ref('1.0.0')
const tools = ref<SkillToolScanItem[]>([])
const selectedIds = ref<string[]>([])
const feedback = ref<{ type: 'success' | 'warning' | 'error'; text: string } | null>(null)

const selectedInstalledCount = computed(
  () =>
    tools.value.filter((t) => selectedIds.value.includes(t.id) && t.status !== 'not-installed')
      .length
)

function statusLabel(status: SkillToolScanItem['status'], version: string | null): string {
  switch (status) {
    case 'installed':
      return `已安装 v${version || bundledVersion.value}`
    case 'outdated':
      return `可升级（当前 v${version}）`
    case 'appOutdated':
      return `本地较新 v${version}`
    case 'unknown':
      return '已有第三方同名技能'
    default:
      return '未安装'
  }
}

function statusTagType(status: SkillToolScanItem['status']) {
  if (status === 'installed') return 'success'
  if (status === 'outdated') return 'warning'
  if (status === 'appOutdated' || status === 'unknown') return 'info'
  return 'info'
}

function toggleTool(id: string, checked: boolean) {
  if (checked) {
    if (!selectedIds.value.includes(id)) selectedIds.value = [...selectedIds.value, id]
  } else {
    selectedIds.value = selectedIds.value.filter((x) => x !== id)
  }
}

function selectDetected() {
  selectedIds.value = tools.value.filter((t) => t.toolInstalled).map((t) => t.id)
}

async function refreshScan() {
  loading.value = true
  feedback.value = null
  try {
    const res = (await window.electron.ipcRenderer.invoke('skill-installer:scan')) as {
      bundledVersion: string
      tools: SkillToolScanItem[]
    }
    bundledVersion.value = res.bundledVersion
    tools.value = res.tools
    if (!selectedIds.value.length) selectDetected()
  } catch (err) {
    feedback.value = {
      type: 'error',
      text: `扫描失败：${err instanceof Error ? err.message : String(err)}`
    }
  } finally {
    loading.value = false
  }
}

async function handleInstall() {
  if (!selectedIds.value.length || busy.value) return
  busy.value = 'install'
  feedback.value = null
  try {
    const res = (await window.electron.ipcRenderer.invoke('skill-installer:install', {
      toolIds: [...selectedIds.value],
      forceToolIds: [...selectedIds.value]
    })) as {
      results: Array<{ label: string; status: string; error?: string }>
      scan: { bundledVersion: string; tools: SkillToolScanItem[] }
    }
    tools.value = res.scan.tools
    const ok = res.results.filter((r) => r.status === 'success').length
    const failed = res.results.filter((r) => r.status === 'failed')
    feedback.value = failed.length
      ? {
          type: 'warning',
          text: `成功 ${ok} 项，失败 ${failed.length} 项：${failed.map((f) => `${f.label}(${f.error})`).join('；')}`
        }
      : { type: 'success', text: `已成功安装 / 更新到 ${ok} 个 AI 工具。` }
  } catch (err) {
    feedback.value = {
      type: 'error',
      text: `安装失败：${err instanceof Error ? err.message : String(err)}`
    }
  } finally {
    busy.value = ''
  }
}

async function handleDelete() {
  if (!selectedInstalledCount.value || busy.value) return
  busy.value = 'delete'
  feedback.value = null
  try {
    const res = (await window.electron.ipcRenderer.invoke('skill-installer:delete', {
      toolIds: [...selectedIds.value]
    })) as {
      results: Array<{ label: string; status: string; error?: string }>
      scan: { bundledVersion: string; tools: SkillToolScanItem[] }
    }
    tools.value = res.scan.tools
    const ok = res.results.filter((r) => r.status === 'success').length
    feedback.value = { type: 'success', text: `已从 ${ok} 个 AI 工具中移除技能。` }
  } catch (err) {
    feedback.value = {
      type: 'error',
      text: `卸载失败：${err instanceof Error ? err.message : String(err)}`
    }
  } finally {
    busy.value = ''
  }
}

watch(
  () => props.modelValue,
  (visible) => {
    if (visible) void refreshScan()
  },
  { immediate: true }
)
</script>

<style scoped>
.skill-inst__desc {
  margin: 0 0 12px;
  font-size: 13px;
  line-height: 1.6;
  color: var(--el-text-color-secondary);
}
.skill-inst__bar {
  display: flex;
  gap: 8px;
  margin-bottom: 12px;
}
.skill-inst__grid {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 8px;
  max-height: 360px;
  overflow-y: auto;
  padding-right: 4px;
}
.skill-inst__card {
  display: flex;
  align-items: flex-start;
  gap: 8px;
  padding: 10px;
  border-radius: 8px;
  border: 1px solid var(--el-border-color-light);
  cursor: pointer;
  background: var(--el-bg-color, #fff);
}
.skill-inst__card.is-selected {
  border-color: var(--el-color-primary);
  background: var(--el-color-primary-light-9);
}
.skill-inst__info {
  min-width: 0;
  flex: 1;
}
.skill-inst__title {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 6px;
  font-size: 13px;
  font-weight: 500;
}
.skill-inst__path {
  margin-top: 4px;
  font-size: 11px;
  color: var(--el-text-color-secondary);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.skill-inst__footer {
  display: flex;
  align-items: center;
  justify-content: space-between;
}
.skill-inst__footer-right {
  display: flex;
  gap: 8px;
}
</style>
