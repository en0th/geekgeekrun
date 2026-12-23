<template>
  <el-dialog
    :model-value="modelValue"
    :close-on-click-modal="false"
    :close-on-press-escape="true"
    :title="dialogTitle"
    width="760px"
    @update:model-value="emit('update:modelValue', $event)"
  >
    <div class="job-type-picker__hint">
      选项来自 BOSS 官方职位类型枚举（共 {{ stats.total }} 个分类节点）：勾选一级/二级分类会连同其下所有子类型一起选中，同名分类自动去重。
    </div>
    <div class="job-type-picker__toolbar">
      <el-input v-model="keyword" placeholder="搜索职位类型，如 Java、前端开发、产品经理" clearable />
      <el-button :disabled="!selectedNames.length" @click="clearSelection">清空选择</el-button>
    </div>
    <div class="job-type-picker__tree">
      <el-tree
        ref="treeRef"
        :data="tree"
        node-key="__pickerKey"
        show-checkbox
        :props="treeProps"
        :default-expanded-keys="defaultExpandedKeys"
        :expand-on-click-node="false"
        :filter-node-method="filterNode"
        @check="refreshSelected"
      />
    </div>
    <div class="job-type-picker__summary">
      <span>
        已选 <b>{{ selectedNames.length }}</b> 个职位类型<span v-if="selectedNames.length">（含子类型）</span>
      </span>
      <span class="job-type-picker__subhint">{{ summaryHint }}</span>
    </div>
    <el-input
      :model-value="previewPattern"
      type="textarea"
      readonly
      :autosize="{ minRows: 2, maxRows: 5 }"
      placeholder="勾选职位类型后在这里预览精确匹配规则"
      class="job-type-picker__preview"
    />
    <template #footer>
      <el-button @click="emit('update:modelValue', false)">取消</el-button>
      <el-button type="primary" :disabled="!selectedNames.length" @click="apply">
        {{ applyLabel }}
      </el-button>
    </template>
  </el-dialog>
</template>

<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue'
import { ElButton, ElDialog, ElInput, ElTree } from 'element-plus'
import {
  BOSS_POSITION_TYPES,
  BOSS_POSITION_TYPE_STATS,
  buildJobTypeRegExpFromNames
} from '@geekgeekrun/geek-auto-start-chat-with-boss/boss-position-types.mjs'

interface BossPositionTypeNode {
  code: number
  name: string
  subLevelModelList?: BossPositionTypeNode[]
}

interface PickerNode {
  code: number
  name: string
  /** BOSS 数据里 code 会跨分类复用，el-tree 的 node-key 必须用这份唯一键。 */
  __pickerKey: number
  subLevelModelList?: PickerNode[]
}

let pickerKeySeed = 0
function nextPickerKey(): number {
  pickerKeySeed += 1
  return pickerKeySeed
}

function withPickerKeys(nodes: BossPositionTypeNode[]): PickerNode[] {
  return nodes.map((node) => {
    const pickerNode: PickerNode = {
      code: node.code,
      name: node.name,
      __pickerKey: nextPickerKey()
    }
    if (node.subLevelModelList) {
      pickerNode.subLevelModelList = withPickerKeys(node.subLevelModelList)
    }
    return pickerNode
  })
}

const props = withDefaults(
  defineProps<{
    modelValue: boolean
    mode?: 'categories' | 'regex'
    initialNames?: string[]
  }>(),
  { modelValue: false, mode: 'categories', initialNames: () => [] }
)

const emit = defineEmits<{
  (event: 'update:modelValue', value: boolean): void
  (event: 'apply', pattern: string, names: string[]): void
}>()

const stats = BOSS_POSITION_TYPE_STATS
const dialogTitle = computed(() =>
  props.mode === 'regex' ? '从 BOSS 官方职位类型生成正则' : '从 BOSS 官方职位分类选择'
)
const summaryHint = computed(() =>
  props.mode === 'regex'
    ? '应用后将写入职位类型正则输入框'
    : '应用后将合并添加到“职位分类关键词”列表中'
)
const applyLabel = computed(() =>
  props.mode === 'regex' ? '应用到职位类型正则' : '应用所选职位分类'
)

// el-tree 会向节点挂内部属性；枚举数据已冻结，必须提供可写副本。
const tree = withPickerKeys(
  JSON.parse(JSON.stringify(BOSS_POSITION_TYPES)) as BossPositionTypeNode[]
)
const treeProps = { label: 'name', children: 'subLevelModelList' }
const defaultExpandedKeys = tree.slice(0, 1).map((node) => node.__pickerKey)

const treeRef = ref<InstanceType<typeof ElTree>>()
const keyword = ref('')
const selectedNames = ref<string[]>([])

const previewPattern = computed(() => buildJobTypeRegExpFromNames(selectedNames.value))

function filterNode(value: string, data: Record<string, unknown>): boolean {
  const needle = String(value ?? '')
    .trim()
    .toLowerCase()
  if (!needle) return true
  return String(data?.name ?? '')
    .toLowerCase()
    .includes(needle)
}

function expandMatchingBranches(value: string): void {
  const needle = String(value ?? '')
    .trim()
    .toLowerCase()
  if (!needle) return
  const keysToExpand = new Set<number>()
  const walk = (nodes: PickerNode[], ancestors: number[]) => {
    for (const node of nodes) {
      const matched = node.name.toLowerCase().includes(needle)
      if (matched) {
        for (const key of ancestors) keysToExpand.add(key)
        keysToExpand.add(node.__pickerKey)
      }
      if (node.subLevelModelList) {
        walk(node.subLevelModelList, [...ancestors, node.__pickerKey])
      }
    }
  }
  walk(tree, [])
  for (const key of keysToExpand) treeRef.value?.getNode(key)?.expand()
}

watch(keyword, (value) => {
  treeRef.value?.filter(value)
  void nextTick(() => expandMatchingBranches(value))
})

function collectKeysByNames(targetNames: string[]): number[] {
  const wanted = new Set(targetNames.map((n) => String(n ?? '').trim().toLowerCase()).filter(Boolean))
  if (!wanted.size) return []
  const keys: number[] = []
  const walk = (nodes: PickerNode[]) => {
    for (const node of nodes) {
      if (wanted.has(node.name.toLowerCase())) {
        keys.push(node.__pickerKey)
      }
      if (node.subLevelModelList) walk(node.subLevelModelList)
    }
  }
  walk(tree)
  return keys
}

watch(
  () => props.modelValue,
  (visible) => {
    if (!visible) return
    keyword.value = ''
    void nextTick(() => {
      treeRef.value?.filter('')
      const keys = collectKeysByNames(props.initialNames)
      treeRef.value?.setCheckedKeys(keys)
      refreshSelected()
    })
  }
)

function namesFromNodes(nodes: unknown[]): string[] {
  const names: string[] = []
  const seen = new Set<string>()
  const walk = (list: unknown[]) => {
    for (const raw of list) {
      const node = raw as { data?: unknown; name?: unknown; subLevelModelList?: unknown }
      const data = (node?.data ?? node) as BossPositionTypeNode | undefined
      if (!data) continue
      const name = typeof data.name === 'string' ? data.name.trim() : ''
      if (name) {
        const key = name.toLowerCase()
        if (!seen.has(key)) {
          seen.add(key)
          names.push(name)
        }
      }
      if (Array.isArray(data.subLevelModelList)) walk(data.subLevelModelList)
    }
  }
  walk(nodes)
  return names
}

function refreshSelected(): void {
  const checked = treeRef.value?.getCheckedNodes(false, false) ?? []
  selectedNames.value = namesFromNodes(checked)
}

function clearSelection(): void {
  treeRef.value?.setCheckedKeys([])
  selectedNames.value = []
}

function apply(): void {
  if (!selectedNames.value.length) return
  emit('apply', previewPattern.value, [...selectedNames.value])
  emit('update:modelValue', false)
}

defineExpose({ selectedNames, previewPattern, refreshSelected, clearSelection, filterNode })
</script>

<style scoped>
.job-type-picker__hint {
  font-size: 12px;
  color: var(--el-text-color-secondary);
  line-height: 1.6;
  margin-bottom: 10px;
}
.job-type-picker__toolbar {
  display: flex;
  gap: 8px;
  margin-bottom: 10px;
}
.job-type-picker__tree {
  height: 340px;
  overflow: auto;
  border: 1px solid var(--el-border-color);
  border-radius: 6px;
  padding: 6px;
}
.job-type-picker__summary {
  margin-top: 10px;
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 8px;
  font-size: 12px;
}
.job-type-picker__subhint {
  color: var(--el-text-color-secondary);
}
.job-type-picker__preview {
  margin-top: 6px;
}
</style>
