<template>
  <div class="resume-library-page">
    <aside class="resume-sidebar">
      <div class="resume-sidebar__head">
        <div class="resume-sidebar__title">
          <strong>简历库</strong>
          <span class="resume-sidebar__count">{{ entries.length }} / {{ MAX_RESUME_COUNT }}</span>
        </div>
        <el-button
          type="primary"
          size="small"
          :icon="Plus"
          :disabled="entries.length >= MAX_RESUME_COUNT"
          @click="handleAddResume"
          >新建</el-button
        >
      </div>

      <div
        class="resume-dropzone"
        :class="{ 'is-dragging': isDragging, 'is-busy': importing }"
        @dragover.prevent="isDragging = true"
        @dragleave.prevent="isDragging = false"
        @drop.prevent="handleDropFile"
        @click="triggerFilePicker"
      >
        <input
          ref="fileInputRef"
          type="file"
          class="hidden-file-input"
          :accept="acceptExtensions"
          @change="handleFilePicked"
        />
        <div class="resume-dropzone__title">
          {{ importing ? '正在调用 AI 解析简历…' : '拖拽或点击 AI 导入简历' }}
        </div>
        <div class="resume-dropzone__sub">
          支持 PDF / DOCX / PPTX / MD / TXT / 图片（≤20MB）
        </div>
      </div>

      <div class="resume-list">
        <div
          v-for="entry in entries"
          :key="entry.id"
          class="resume-item"
          :class="{ 'is-active': entry.id === activeId }"
          @click="selectResume(entry.id)"
        >
          <div class="resume-item__top">
            <span class="resume-item__alias" :title="entry.alias">
              {{ entry.alias }}
              <span v-if="dirtyIds.has(entry.id)" class="resume-item__dirty" title="有未保存改动"
                >*</span
              >
            </span>
            <el-tag v-if="entry.source === 'import'" size="small" effect="plain">AI导入</el-tag>
          </div>
          <div class="resume-item__meta">
            <span>{{ entry.content.expectJob || entry.content.name || '未填写职位' }}</span>
          </div>
          <div class="resume-item__actions" @click.stop>
            <el-tooltip content="是否参与 AI 复聊与岗位匹配" placement="top">
              <el-switch
                :model-value="entry.enabled"
                size="small"
                @update:model-value="(val) => handleToggleEnabled(entry.id, Boolean(val))"
              />
            </el-tooltip>
            <el-button link size="small" @click="handleRenameResume(entry)">重命名</el-button>
            <el-button
              link
              type="danger"
              size="small"
              :disabled="entries.length <= 1"
              @click="handleDeleteResume(entry)"
              >删除</el-button
            >
          </div>
        </div>
      </div>
    </aside>

    <div class="resume-main">
      <div v-if="activeEntry" class="resume-main__scroll">
        <div class="resume-main__header">
          <div>
            <h2>{{ activeEntry.alias }}</h2>
            <p class="resume-main__subtitle">
              有效字数：{{ activeLlmMarkdown.length }} 字（建议 &gt; 800 字以提升 AI 生成质量）
            </p>
          </div>
          <el-button size="small" plain @click="previewDialogVisible = true"
            >预览发送给 AI 的脱敏文本</el-button
          >
        </div>

        <el-alert type="info" :closable="false" class="mb16px">
          隐私保护：电话、邮箱、生日、微信号、籍贯、政治面貌及期望薪资/城市仅保存在本地，发送给大模型时会自动排除，并对正文里误填的手机号/邮箱/身份证号做脱敏处理。
        </el-alert>

        <el-form label-position="top" class="resume-editor-form">
          <div class="grid-2">
            <el-form-item label="姓名">
              <el-input v-model="activeEntry.content.name" @input="markDirty(activeEntry.id)" />
            </el-form-item>
            <el-form-item label="工作年限">
              <el-input
                v-model="activeEntry.content.workYearDesc"
                placeholder="例如：5年"
                @input="markDirty(activeEntry.id)"
              />
            </el-form-item>
            <el-form-item label="期望职位">
              <el-input
                v-model="activeEntry.content.expectJob"
                @input="markDirty(activeEntry.id)"
              />
            </el-form-item>
            <el-form-item label="期望薪资（k/月，仅本地留存）">
              <div class="grid-2-tight">
                <el-input
                  v-model="activeEntry.content.expectSalary[0]"
                  placeholder="下限"
                  @input="markDirty(activeEntry.id)"
                />
                <el-input
                  v-model="activeEntry.content.expectSalary[1]"
                  placeholder="上限"
                  @input="markDirty(activeEntry.id)"
                />
              </div>
            </el-form-item>
          </div>

          <details class="optional-fields">
            <summary>更多个人与联系方式（仅本地保存，不会发送给大模型）</summary>
            <div class="grid-3 mt10px">
              <el-form-item label="期望城市">
                <el-input
                  v-model="activeEntry.content.expectCity"
                  @input="markDirty(activeEntry.id)"
                />
              </el-form-item>
              <el-form-item label="参加工作时间">
                <el-input
                  v-model="activeEntry.content.workStartYearMon"
                  placeholder="YYYY-MM"
                  @input="markDirty(activeEntry.id)"
                />
              </el-form-item>
              <el-form-item label="生日">
                <el-input
                  v-model="activeEntry.content.birthday"
                  placeholder="YYYY-MM"
                  @input="markDirty(activeEntry.id)"
                />
              </el-form-item>
              <el-form-item label="电话">
                <el-input v-model="activeEntry.content.phone" @input="markDirty(activeEntry.id)" />
              </el-form-item>
              <el-form-item label="邮箱">
                <el-input v-model="activeEntry.content.email" @input="markDirty(activeEntry.id)" />
              </el-form-item>
              <el-form-item label="微信号">
                <el-input v-model="activeEntry.content.wechat" @input="markDirty(activeEntry.id)" />
              </el-form-item>
            </div>
          </details>

          <div class="mb18px">
            <AiTextField
              :model-value="activeEntry.content.userDescription"
              field-label="个人优势"
              placeholder="突出核心技术栈、业务领域与代表成果…"
              :context="{ 职务: activeEntry.content.expectJob }"
              @update:model-value="
                (v) => {
                  activeEntry!.content.userDescription = v
                  markDirty(activeEntry!.id)
                }
              "
            />
          </div>

          <section class="exp-section">
            <div class="exp-section__head">
              <h3>工作经历</h3>
              <el-button size="small" :icon="Plus" @click="addWorkExp">新增工作经历</el-button>
            </div>
            <div
              v-for="(exp, index) in activeEntry.content.geekWorkExpList"
              :key="'work-' + index"
              class="exp-card"
            >
              <div class="exp-card__side">
                <el-button
                  :disabled="index <= 0"
                  circle
                  size="small"
                  :icon="ArrowUp"
                  @click="moveWorkExp(index, -1)"
                />
                <el-button
                  :disabled="index >= activeEntry.content.geekWorkExpList.length - 1"
                  circle
                  size="small"
                  :icon="ArrowDown"
                  @click="moveWorkExp(index, 1)"
                />
                <el-button
                  :disabled="activeEntry.content.geekWorkExpList.length <= 1"
                  circle
                  size="small"
                  :icon="Delete"
                  @click="removeWorkExp(index)"
                />
              </div>
              <div class="exp-card__body">
                <div class="grid-3">
                  <el-form-item label="公司名称" required>
                    <el-input v-model="exp.company" @input="markDirty(activeEntry.id)" />
                  </el-form-item>
                  <el-form-item label="职务">
                    <el-input v-model="exp.positionName" @input="markDirty(activeEntry.id)" />
                  </el-form-item>
                  <el-form-item label="任职时间">
                    <div class="grid-2-tight">
                      <el-input
                        v-model="exp.startYearMon"
                        placeholder="开始 YYYY-MM"
                        @input="markDirty(activeEntry.id)"
                      />
                      <el-input
                        v-model="exp.endYearMon"
                        placeholder="结束 YYYY-MM"
                        @input="markDirty(activeEntry.id)"
                      />
                    </div>
                  </el-form-item>
                </div>
                <AiTextField
                  :model-value="exp.workDescription"
                  field-label="工作描述"
                  :context="{
                    公司: exp.company,
                    职务: exp.positionName,
                    时间: [exp.startYearMon, exp.endYearMon].filter(Boolean).join(' 至 ')
                  }"
                  @update:model-value="
                    (v) => {
                      exp.workDescription = v
                      markDirty(activeEntry!.id)
                    }
                  "
                />
                <div class="mt10px">
                  <AiTextField
                    :model-value="exp.performance"
                    field-label="工作业绩"
                    :context="{
                      公司: exp.company,
                      职务: exp.positionName
                    }"
                    @update:model-value="
                      (v) => {
                        exp.performance = v
                        markDirty(activeEntry!.id)
                      }
                    "
                  />
                </div>
              </div>
            </div>
          </section>

          <section class="exp-section">
            <div class="exp-section__head">
              <h3>项目经历</h3>
              <el-button size="small" :icon="Plus" @click="addProjExp">新增项目经历</el-button>
            </div>
            <div
              v-for="(proj, index) in activeEntry.content.geekProjExpList"
              :key="'proj-' + index"
              class="exp-card"
            >
              <div class="exp-card__side">
                <el-button
                  :disabled="index <= 0"
                  circle
                  size="small"
                  :icon="ArrowUp"
                  @click="moveProjExp(index, -1)"
                />
                <el-button
                  :disabled="index >= activeEntry.content.geekProjExpList.length - 1"
                  circle
                  size="small"
                  :icon="ArrowDown"
                  @click="moveProjExp(index, 1)"
                />
                <el-button
                  :disabled="activeEntry.content.geekProjExpList.length <= 1"
                  circle
                  size="small"
                  :icon="Delete"
                  @click="removeProjExp(index)"
                />
              </div>
              <div class="exp-card__body">
                <div class="grid-3">
                  <el-form-item label="项目名称" required>
                    <el-input v-model="proj.name" @input="markDirty(activeEntry.id)" />
                  </el-form-item>
                  <el-form-item label="项目角色">
                    <el-input v-model="proj.roleName" @input="markDirty(activeEntry.id)" />
                  </el-form-item>
                  <el-form-item label="项目时间">
                    <div class="grid-2-tight">
                      <el-input
                        v-model="proj.startYearMon"
                        placeholder="开始 YYYY-MM"
                        @input="markDirty(activeEntry.id)"
                      />
                      <el-input
                        v-model="proj.endYearMon"
                        placeholder="结束 YYYY-MM"
                        @input="markDirty(activeEntry.id)"
                      />
                    </div>
                  </el-form-item>
                </div>
                <AiTextField
                  :model-value="proj.projectDescription"
                  field-label="项目描述"
                  :context="{
                    项目名称: proj.name,
                    项目角色: proj.roleName
                  }"
                  @update:model-value="
                    (v) => {
                      proj.projectDescription = v
                      markDirty(activeEntry!.id)
                    }
                  "
                />
                <div class="mt10px">
                  <AiTextField
                    :model-value="proj.performance"
                    field-label="项目业绩"
                    :context="{
                      项目名称: proj.name,
                      项目角色: proj.roleName
                    }"
                    @update:model-value="
                      (v) => {
                        proj.performance = v
                        markDirty(activeEntry!.id)
                      }
                    "
                  />
                </div>
              </div>
            </div>
          </section>

          <section class="exp-section">
            <div class="exp-section__head">
              <h3>教育经历（选填）</h3>
              <el-button size="small" :icon="Plus" @click="addEducation">新增教育经历</el-button>
            </div>
            <div
              v-for="(edu, index) in activeEntry.content.educationList ?? []"
              :key="'edu-' + index"
              class="exp-card"
            >
              <div class="exp-card__side">
                <el-button circle size="small" :icon="Delete" @click="removeEducation(index)" />
              </div>
              <div class="exp-card__body">
                <div class="grid-3">
                  <el-form-item label="学校">
                    <el-input v-model="edu.school" @input="markDirty(activeEntry.id)" />
                  </el-form-item>
                  <el-form-item label="专业">
                    <el-input v-model="edu.major" @input="markDirty(activeEntry.id)" />
                  </el-form-item>
                  <el-form-item label="学历">
                    <el-input v-model="edu.degree" @input="markDirty(activeEntry.id)" />
                  </el-form-item>
                </div>
                <div class="grid-2">
                  <el-form-item label="入学年份">
                    <el-input
                      v-model="edu.startYear"
                      placeholder="YYYY"
                      @input="markDirty(activeEntry.id)"
                    />
                  </el-form-item>
                  <el-form-item label="毕业年份">
                    <el-input
                      v-model="edu.endYear"
                      placeholder="YYYY"
                      @input="markDirty(activeEntry.id)"
                    />
                  </el-form-item>
                </div>
              </div>
            </div>
          </section>
        </el-form>
      </div>

      <footer class="resume-footer">
        <div class="resume-footer__status">
          <span v-if="statusMessage">{{ statusMessage }}</span>
        </div>
        <div class="resume-footer__actions">
          <el-button @click="handleClose">关闭</el-button>
          <el-button :loading="saving" @click="handleSaveCurrent">保存当前简历</el-button>
          <el-button type="primary" :loading="saving" @click="handleSaveAll"
            >保存全部并关闭</el-button
          >
        </div>
      </footer>
    </div>

    <el-dialog v-model="previewDialogVisible" title="发送给 AI 的脱敏简历投影" width="680px">
      <el-input
        :model-value="activeLlmMarkdown || '（当前简历尚未填写可发送内容）'"
        type="textarea"
        readonly
        :autosize="{ minRows: 10, maxRows: 20 }"
      />
      <template #footer>
        <el-button type="primary" @click="previewDialogVisible = false">知道了</el-button>
      </template>
    </el-dialog>
  </div>
</template>

<script lang="ts" setup>
import { computed, onMounted, ref } from 'vue'
import {
  ElAlert,
  ElButton,
  ElDialog,
  ElForm,
  ElFormItem,
  ElInput,
  ElMessage,
  ElMessageBox,
  ElSwitch,
  ElTag,
  ElTooltip
} from 'element-plus'
import { ArrowDown, ArrowUp, Delete, Plus } from '@element-plus/icons-vue'
import AiTextField from './AiTextField.vue'
import {
  MAX_RESUME_ALIAS_LENGTH,
  MAX_RESUME_COUNT,
  createResumeEntry,
  formatResumeForLlm,
  resumeContentEnoughDetect,
  type ResumeEntry
} from '../../../../common/utils/resume'
import { SUPPORTED_RESUME_EXTENSIONS } from '../../../../common/utils/resume-import'

const acceptExtensions = SUPPORTED_RESUME_EXTENSIONS.join(',')
const fileInputRef = ref<HTMLInputElement | null>(null)
const entries = ref<ResumeEntry[]>([])
const activeId = ref<string>('')
const dirtyIds = ref<Set<string>>(new Set())
const isDragging = ref(false)
const importing = ref(false)
const saving = ref(false)
const statusMessage = ref('')
const previewDialogVisible = ref(false)

function createBlankContent() {
  return {
    name: '',
    workYearDesc: '',
    expectJob: '',
    userDescription: '',
    expectSalary: ['', ''] as [string, string],
    geekWorkExpList: [
      {
        company: '',
        positionName: '',
        startYearMon: '',
        endYearMon: '',
        performance: '',
        workDescription: ''
      }
    ],
    geekProjExpList: [
      {
        name: '',
        startYearMon: '',
        endYearMon: '',
        roleName: '',
        projectDescription: '',
        performance: ''
      }
    ],
    educationList: []
  }
}

function ensureEditableRows(entry: ResumeEntry): ResumeEntry {
  if (!entry.content.geekWorkExpList?.length) {
    entry.content.geekWorkExpList = createBlankContent().geekWorkExpList
  }
  if (!entry.content.geekProjExpList?.length) {
    entry.content.geekProjExpList = createBlankContent().geekProjExpList
  }
  if (!Array.isArray(entry.content.educationList)) {
    entry.content.educationList = []
  }
  if (!Array.isArray(entry.content.expectSalary) || entry.content.expectSalary.length < 2) {
    entry.content.expectSalary = ['', '']
  }
  return entry
}

const activeEntry = computed(
  () => entries.value.find((item) => item.id === activeId.value) ?? entries.value[0] ?? null
)

const activeLlmMarkdown = computed(() =>
  activeEntry.value ? formatResumeForLlm(activeEntry.value.content) : ''
)

function markDirty(id: string) {
  const next = new Set(dirtyIds.value)
  next.add(id)
  dirtyIds.value = next
}

function selectResume(id: string) {
  activeId.value = id
}

function handleAddResume() {
  if (entries.value.length >= MAX_RESUME_COUNT) return
  const entry = ensureEditableRows(
    createResumeEntry({
      alias: `简历${entries.value.length + 1}`,
      content: createBlankContent()
    })
  )
  entries.value.push(entry)
  activeId.value = entry.id
  markDirty(entry.id)
}

async function handleToggleEnabled(id: string, enabled: boolean) {
  const target = entries.value.find((item) => item.id === id)
  if (!target) return
  target.enabled = enabled
  if (!dirtyIds.value.has(id)) {
    try {
      await electron.ipcRenderer.invoke('resume-library:set-enabled', { id, enabled })
      statusMessage.value = enabled ? `已启用「${target.alias}」` : `已停用「${target.alias}」`
    } catch {
      markDirty(id)
    }
  }
}

async function handleRenameResume(entry: ResumeEntry) {
  try {
    const { value } = await ElMessageBox.prompt('输入新的简历名称（最多 30 字）', '重命名简历', {
      inputValue: entry.alias,
      confirmButtonText: '确定',
      cancelButtonText: '取消',
      inputValidator: (v) => {
        const trimmed = String(v ?? '').trim()
        if (!trimmed) return '名称不能为空'
        if (trimmed.length > MAX_RESUME_ALIAS_LENGTH) return `最多 ${MAX_RESUME_ALIAS_LENGTH} 个字`
        return true
      }
    })
    const nextAlias = value.trim()
    entry.alias = nextAlias
    entry.name = nextAlias
    try {
      await electron.ipcRenderer.invoke('resume-library:rename', { id: entry.id, alias: nextAlias })
      statusMessage.value = `已重命名为「${nextAlias}」`
    } catch {
      markDirty(entry.id)
    }
  } catch {
    // user cancelled
  }
}

async function handleDeleteResume(entry: ResumeEntry) {
  if (entries.value.length <= 1) return
  try {
    await ElMessageBox.confirm(`确定删除简历「${entry.alias}」吗？此操作不可撤销。`, '删除简历', {
      type: 'warning',
      confirmButtonText: '删除',
      cancelButtonText: '取消'
    })
  } catch {
    return
  }
  entries.value = entries.value.filter((item) => item.id !== entry.id)
  const nextDirty = new Set(dirtyIds.value)
  nextDirty.delete(entry.id)
  dirtyIds.value = nextDirty
  if (activeId.value === entry.id) {
    activeId.value = entries.value[0]?.id ?? ''
  }
  try {
    await electron.ipcRenderer.invoke('resume-library:delete', { id: entry.id })
    statusMessage.value = `已删除「${entry.alias}」`
  } catch {
    // entry may have been unsaved draft only
  }
}

function triggerFilePicker() {
  if (importing.value) return
  fileInputRef.value?.click()
}

async function importFileList(fileList: FileList | null) {
  if (!fileList?.length || importing.value) return
  const file = fileList[0]
  importing.value = true
  statusMessage.value = `正在使用 AI 解析 ${file.name}…`
  try {
    const buffer = await file.arrayBuffer()
    const response = (await electron.ipcRenderer.invoke('resume-editor:import-file', {
      files: [{ name: file.name, bytes: new Uint8Array(buffer) }]
    })) as { entry: ResumeEntry; entries: ResumeEntry[]; warnings?: string[] }
    if (Array.isArray(response?.entries)) {
      entries.value = response.entries.map(ensureEditableRows)
    }
    if (response?.entry?.id) {
      activeId.value = response.entry.id
    }
    ElMessage.success(`已成功导入简历「${response?.entry?.alias || file.name}」`)
    if (response?.warnings?.length) {
      ElMessage.warning(response.warnings.join('；'))
    }
    statusMessage.value = `已导入「${response?.entry?.alias || file.name}」`
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err)
    ElMessage.error(
      msg.includes('LLM_CONFIG_MISSING')
        ? '请先在「设置 → AI 模型」中配置并启用模型后再使用 AI 简历导入'
        : `导入失败：${msg}`
    )
    statusMessage.value = ''
  } finally {
    importing.value = false
    if (fileInputRef.value) fileInputRef.value.value = ''
  }
}

function handleFilePicked(ev: Event) {
  const input = ev.target as HTMLInputElement
  void importFileList(input.files)
}

function handleDropFile(ev: DragEvent) {
  isDragging.value = false
  void importFileList(ev.dataTransfer?.files ?? null)
}

function addWorkExp() {
  if (!activeEntry.value) return
  activeEntry.value.content.geekWorkExpList.push(createBlankContent().geekWorkExpList[0])
  markDirty(activeEntry.value.id)
}

function moveWorkExp(index: number, delta: number) {
  if (!activeEntry.value) return
  const list = activeEntry.value.content.geekWorkExpList
  const target = index + delta
  if (target < 0 || target >= list.length) return
  ;[list[index], list[target]] = [list[target], list[index]]
  markDirty(activeEntry.value.id)
}

function removeWorkExp(index: number) {
  if (!activeEntry.value || activeEntry.value.content.geekWorkExpList.length <= 1) return
  activeEntry.value.content.geekWorkExpList.splice(index, 1)
  markDirty(activeEntry.value.id)
}

function addProjExp() {
  if (!activeEntry.value) return
  activeEntry.value.content.geekProjExpList.push(createBlankContent().geekProjExpList[0])
  markDirty(activeEntry.value.id)
}

function moveProjExp(index: number, delta: number) {
  if (!activeEntry.value) return
  const list = activeEntry.value.content.geekProjExpList
  const target = index + delta
  if (target < 0 || target >= list.length) return
  ;[list[index], list[target]] = [list[target], list[index]]
  markDirty(activeEntry.value.id)
}

function removeProjExp(index: number) {
  if (!activeEntry.value || activeEntry.value.content.geekProjExpList.length <= 1) return
  activeEntry.value.content.geekProjExpList.splice(index, 1)
  markDirty(activeEntry.value.id)
}

function addEducation() {
  if (!activeEntry.value) return
  activeEntry.value.content.educationList ??= []
  activeEntry.value.content.educationList.push({
    school: '',
    degree: '',
    startYear: '',
    endYear: '',
    major: '',
    inSchoolDescription: ''
  })
  markDirty(activeEntry.value.id)
}

function removeEducation(index: number) {
  if (!activeEntry.value?.content.educationList) return
  activeEntry.value.content.educationList.splice(index, 1)
  markDirty(activeEntry.value.id)
}

async function confirmLengthIfShort(entry: ResumeEntry): Promise<boolean> {
  if (resumeContentEnoughDetect(entry)) return true
  try {
    await ElMessageBox.confirm(
      `简历「${entry.alias}」的有效正文不足 800 字，可能影响 AI 复聊质量。仍要继续保存吗？`,
      '提示',
      {
        cancelButtonText: '继续补充',
        confirmButtonText: '仍然保存'
      }
    )
    return true
  } catch {
    return false
  }
}

async function handleSaveCurrent() {
  if (!activeEntry.value || saving.value) return
  if (!(await confirmLengthIfShort(activeEntry.value))) return
  saving.value = true
  try {
    const payload = JSON.parse(JSON.stringify(activeEntry.value)) as ResumeEntry
    const saved = (await electron.ipcRenderer.invoke(
      'resume-library:save-entry',
      payload
    )) as ResumeEntry[]
    entries.value = saved.map(ensureEditableRows)
    const nextDirty = new Set(dirtyIds.value)
    nextDirty.delete(payload.id)
    dirtyIds.value = nextDirty
    statusMessage.value = `已保存「${payload.alias}」`
    ElMessage.success('已保存当前简历')
  } catch (err) {
    ElMessage.error(`保存失败：${err instanceof Error ? err.message : String(err)}`)
  } finally {
    saving.value = false
  }
}

async function handleSaveAll() {
  if (saving.value) return
  if (activeEntry.value && !(await confirmLengthIfShort(activeEntry.value))) return
  saving.value = true
  try {
    const payload = JSON.parse(JSON.stringify(entries.value)) as ResumeEntry[]
    await electron.ipcRenderer.invoke('resume-library:save-all', payload)
    dirtyIds.value = new Set()
    electron.ipcRenderer.send('close-resume-editor')
  } catch (err) {
    ElMessage.error(`保存失败：${err instanceof Error ? err.message : String(err)}`)
  } finally {
    saving.value = false
  }
}

function handleClose() {
  electron.ipcRenderer.send('close-resume-editor')
}

onMounted(async () => {
  try {
    const loaded = (await electron.ipcRenderer.invoke('resume-library:list')) as ResumeEntry[]
    if (Array.isArray(loaded) && loaded.length) {
      entries.value = loaded.map(ensureEditableRows)
    } else {
      entries.value = [
        ensureEditableRows(createResumeEntry({ alias: '默认简历', content: createBlankContent() }))
      ]
    }
    activeId.value = entries.value[0].id
  } catch (err) {
    ElMessage.error(`读取简历库失败：${err instanceof Error ? err.message : String(err)}`)
    entries.value = [
      ensureEditableRows(createResumeEntry({ alias: '默认简历', content: createBlankContent() }))
    ]
    activeId.value = entries.value[0].id
  }
})
</script>

<style lang="scss" scoped>
.resume-library-page {
  display: flex;
  height: 100vh;
  overflow: hidden;
  background: var(--el-bg-color-page, #f5f7fa);
}

.resume-sidebar {
  width: 268px;
  flex-shrink: 0;
  display: flex;
  flex-direction: column;
  border-right: 1px solid var(--el-border-color-light);
  background: var(--el-bg-color, #fff);
  padding: 14px;
  gap: 12px;
}

.resume-sidebar__head {
  display: flex;
  align-items: center;
  justify-content: space-between;
}

.resume-sidebar__title {
  display: flex;
  align-items: baseline;
  gap: 8px;
  font-size: 15px;
}

.resume-sidebar__count {
  font-size: 12px;
  color: var(--el-text-color-secondary);
}

.resume-dropzone {
  border: 1px dashed var(--el-border-color);
  border-radius: 8px;
  padding: 12px 10px;
  text-align: center;
  cursor: pointer;
  background: var(--el-fill-color-lighter);
  transition: border-color 0.15s, background-color 0.15s;

  &:hover,
  &.is-dragging {
    border-color: var(--el-color-primary);
    background: var(--el-color-primary-light-9);
  }

  &.is-busy {
    opacity: 0.7;
    cursor: wait;
  }
}

.hidden-file-input {
  display: none;
}

.resume-dropzone__title {
  font-size: 13px;
  font-weight: 500;
  color: var(--el-color-primary);
}

.resume-dropzone__sub {
  margin-top: 4px;
  font-size: 11px;
  color: var(--el-text-color-secondary);
  line-height: 1.4;
}

.resume-list {
  flex: 1;
  overflow-y: auto;
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.resume-item {
  border: 1px solid var(--el-border-color-light);
  border-radius: 8px;
  padding: 10px;
  cursor: pointer;
  background: var(--el-bg-color, #fff);
  transition: border-color 0.15s;

  &.is-active {
    border-color: var(--el-color-primary);
    background: var(--el-color-primary-light-9);
  }
}

.resume-item__top {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 6px;
}

.resume-item__alias {
  font-size: 13px;
  font-weight: 600;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.resume-item__dirty {
  color: var(--el-color-warning);
  margin-left: 2px;
}

.resume-item__meta {
  margin-top: 4px;
  font-size: 12px;
  color: var(--el-text-color-secondary);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.resume-item__actions {
  margin-top: 8px;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 4px;
}

.resume-main {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  background: var(--el-bg-color, #fff);
}

.resume-main__scroll {
  flex: 1;
  overflow-y: auto;
  padding: 20px 28px 32px;
}

.resume-main__header {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 12px;
  margin-bottom: 12px;

  h2 {
    margin: 0;
    font-size: 18px;
  }
}

.resume-main__subtitle {
  margin: 4px 0 0;
  font-size: 12px;
  color: var(--el-text-color-secondary);
}

.grid-2 {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 12px;
}

.grid-2-tight {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 6px;
  width: 100%;
}

.grid-3 {
  display: grid;
  grid-template-columns: 1fr 1fr 1.15fr;
  gap: 10px;
}

.optional-fields {
  margin: 4px 0 16px;
  padding: 10px 12px;
  border: 1px solid var(--el-border-color-lighter);
  border-radius: 6px;
  background: var(--el-fill-color-lighter);

  summary {
    cursor: pointer;
    font-size: 13px;
    color: var(--el-text-color-secondary);
  }
}

.exp-section {
  margin-top: 20px;
}

.exp-section__head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-bottom: 10px;

  h3 {
    margin: 0;
    font-size: 15px;
  }
}

.exp-card {
  display: flex;
  gap: 12px;
  padding: 14px;
  margin-bottom: 12px;
  border: 1px solid var(--el-border-color-light);
  border-radius: 8px;
  background: var(--el-fill-color-blank);
}

.exp-card__side {
  display: flex;
  flex-direction: column;
  gap: 6px;
  padding-top: 6px;

  :deep(.el-button + .el-button) {
    margin-left: 0;
  }
}

.exp-card__body {
  flex: 1;
  min-width: 0;
}

.resume-footer {
  border-top: 1px solid var(--el-border-color-light);
  padding: 10px 24px;
  display: flex;
  align-items: center;
  justify-content: space-between;
  background: var(--el-fill-color-light);
}

.resume-footer__status {
  font-size: 12px;
  color: var(--el-text-color-secondary);
}

.resume-footer__actions {
  display: flex;
  gap: 8px;
}
</style>
