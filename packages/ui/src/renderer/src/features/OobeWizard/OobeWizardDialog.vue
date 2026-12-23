<template>
  <el-dialog
    :model-value="modelValue"
    :close-on-click-modal="false"
    :close-on-press-escape="true"
    width="680px"
    title="新手快速引导"
    class="oobe-wizard-dialog"
    @update:model-value="handleDialogVisibility"
  >
    <el-steps :active="stepIndex" finish-status="success" align-center class="oobe-steps">
      <el-step v-for="item in OOBE_STEPS" :key="item.id" :title="item.title" />
    </el-steps>

    <div class="oobe-body">
      <!-- Step 1: Welcome -->
      <section v-if="stepIndex === 0" class="oobe-step">
        <h3>欢迎使用 GeekGeekRun（牛人快跑）</h3>
        <p class="oobe-lead">
          所有配置、登录凭证与岗位数据均保存在你的本机，无遥测上传。只需 4 个简单步骤即可开始，随时可一键跳过。
        </p>
        <div class="oobe-choice-list">
          <OobeChoiceCard
            title="先只收集岗位数据"
            badge="推荐起步"
            description="只抓取与筛选符合条件的岗位入库，绝不向任何招聘者发消息，最适合首次试跑与市场调研。"
            :selected="preferredMode === 'collect'"
            @select="preferredMode = 'collect'"
          />
          <OobeChoiceCard
            title="自动筛选并打招呼"
            description="按你设定的城市、薪资、关键词和防风控节奏，自动向匹配岗位发起沟通。"
            :selected="preferredMode === 'chat'"
            @select="preferredMode = 'chat'"
          />
        </div>
      </section>

      <!-- Step 2: Browser -->
      <section v-else-if="stepIndex === 1" class="oobe-step">
        <h3>配置可用浏览器</h3>
        <p class="oobe-lead">
          自动抓取和登录助手需要一个本地 Chromium / Chrome / Edge 浏览器。
        </p>
        <el-alert
          :type="browserReady ? 'success' : 'warning'"
          :closable="false"
          show-icon
          :title="browserReady ? `浏览器已就绪：${browserPath}` : '尚未配置浏览器'"
        />
        <div class="oobe-actions-row">
          <el-button type="primary" :loading="busy === 'browser-detect'" @click="detectBrowser">
            自动检测本机浏览器
          </el-button>
          <el-button plain :loading="busy === 'browser-download'" @click="downloadBrowser">
            下载内置浏览器
          </el-button>
        </div>
        <p v-if="stepMessage" class="oobe-note">{{ stepMessage }}</p>
      </section>

      <!-- Step 3: BOSS Login -->
      <section v-else-if="stepIndex === 2" class="oobe-step">
        <h3>登录 BOSS 直聘账号</h3>
        <p class="oobe-lead">
          登录凭证仅保存在本机运行目录。你可以现在登录，也可以稍后在「设置 → 账号与浏览器」中完成。
        </p>
        <el-alert
          :type="loginReady ? 'success' : 'info'"
          :closable="false"
          show-icon
          :title="loginReady ? '已检测到有效的 BOSS 登录状态' : '当前尚未检测到有效登录凭证'"
        />
        <div class="oobe-actions-row">
          <el-button
            type="primary"
            :disabled="!browserReady"
            :loading="busy === 'login-open'"
            @click="openLoginAssistant"
          >
            打开登录助手获取凭证
          </el-button>
          <el-button plain :loading="busy === 'login-check'" @click="checkLogin">
            重新检测登录状态
          </el-button>
        </div>
        <p v-if="!browserReady" class="oobe-note">提示：请先在上一步完成浏览器配置。</p>
        <p v-else-if="stepMessage" class="oobe-note">{{ stepMessage }}</p>
      </section>

      <!-- Step 4: First Goal -->
      <section v-else-if="stepIndex === 3" class="oobe-step">
        <h3>设置首轮求职目标（选填）</h3>
        <p class="oobe-lead">
          填写内容仅会温和合并到当前找岗位草稿，不会覆盖或修改你已保存的任何配置模板。
        </p>
        <div class="oobe-field">
          <label>想找的职位关键词（逗号或空格分隔）</label>
          <el-input
            v-model="titlesInput"
            placeholder="例如：前端开发, TypeScript, Vue"
            clearable
          />
        </div>
        <div class="oobe-field">
          <label>期望城市（点击快捷勾选）</label>
          <div class="oobe-city-chips">
            <el-button
              v-for="city in quickCities"
              :key="city"
              size="small"
              :type="selectedCities.includes(city) ? 'primary' : 'default'"
              :plain="!selectedCities.includes(city)"
              @click="toggleCity(city)"
            >
              {{ city }}
            </el-button>
          </div>
        </div>
      </section>

      <!-- Step 5: Done -->
      <section v-else class="oobe-step">
        <h3>准备就绪</h3>
        <p class="oobe-lead">已完成基础引导检查，随时可在「找岗位」页细化更多筛选条件与防风控节奏。</p>
        <ul class="oobe-summary">
          <li>
            <span>起步模式</span>
            <strong>{{ preferredMode === 'collect' ? '只收集岗位数据' : '自动打招呼' }}</strong>
          </li>
          <li>
            <span>浏览器状态</span>
            <strong>{{ browserReady ? '已就绪' : '暂未配置（可稍后设置）' }}</strong>
          </li>
          <li>
            <span>BOSS 登录</span>
            <strong>{{ loginReady ? '已登录' : '暂未登录（可稍后登录）' }}</strong>
          </li>
          <li>
            <span>首轮目标</span>
            <strong>{{ goalSummaryText }}</strong>
          </li>
        </ul>
      </section>
    </div>

    <template #footer>
      <div class="oobe-footer">
        <el-button link @click="handleSkip">跳过引导</el-button>
        <div class="oobe-footer__nav">
          <el-button v-if="stepIndex > 0" @click="prevStep">上一步</el-button>
          <el-button v-if="stepIndex < OOBE_STEPS.length - 1" type="primary" @click="nextStep">
            下一步
          </el-button>
          <el-button v-else type="primary" @click="handleFinish">完成并开始</el-button>
        </div>
      </div>
    </template>
  </el-dialog>
</template>

<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { ElAlert, ElButton, ElDialog, ElInput, ElStep, ElSteps } from 'element-plus'
import OobeChoiceCard from './OobeChoiceCard.vue'
import { OOBE_STEPS } from '../../../../common/oobe-state.mjs'

const props = defineProps<{
  modelValue: boolean
  initialBrowserPath?: string
  initialLoginReady?: boolean
  initialRunMode?: 'chat' | 'collect'
}>()

const emit = defineEmits<{
  (event: 'update:modelValue', value: boolean): void
  (event: 'browser-updated', executablePath: string): void
  (event: 'login-updated', loggedIn: boolean): void
  (
    event: 'complete',
    payload: {
      skipped: boolean
      preferredMode: 'chat' | 'collect'
      goal: { runMode: 'chat' | 'collect'; titles: string[]; cities: string[] }
    }
  ): void
}>()

const quickCities = ['北京', '上海', '深圳', '杭州', '广州', '成都', '南京', '苏州', '武汉']

const stepIndex = ref(0)
const preferredMode = ref<'chat' | 'collect'>('collect')
const browserPath = ref('')
const loginReady = ref(false)
const titlesInput = ref('')
const selectedCities = ref<string[]>([])
const busy = ref('')
const stepMessage = ref('')

const browserReady = computed(() => Boolean(browserPath.value.trim()))

const parsedTitles = computed(() =>
  titlesInput.value
    .split(/[,，、\s]+/)
    .map((s) => s.trim())
    .filter(Boolean)
)

const goalSummaryText = computed(() => {
  const parts: string[] = []
  if (parsedTitles.value.length) parts.push(`职位：${parsedTitles.value.join('、')}`)
  if (selectedCities.value.length) parts.push(`城市：${selectedCities.value.join('、')}`)
  return parts.length ? parts.join('；') : '沿用当前配置（不改动）'
})

watch(
  () => props.modelValue,
  (visible) => {
    if (!visible) return
    stepIndex.value = 0
    preferredMode.value = props.initialRunMode === 'chat' ? 'chat' : 'collect'
    browserPath.value = props.initialBrowserPath || ''
    loginReady.value = Boolean(props.initialLoginReady)
    stepMessage.value = ''
  },
  { immediate: true }
)

function toggleCity(city: string) {
  if (selectedCities.value.includes(city)) {
    selectedCities.value = selectedCities.value.filter((c) => c !== city)
  } else {
    selectedCities.value = [...selectedCities.value, city]
  }
}

async function detectBrowser() {
  if (busy.value) return
  busy.value = 'browser-detect'
  stepMessage.value = ''
  try {
    const found = (await electron.ipcRenderer.invoke('ux-find-browser')) as {
      executablePath?: string
    } | null
    if (found?.executablePath) {
      await electron.ipcRenderer.invoke('ux-save-browser', found)
      browserPath.value = found.executablePath
      emit('browser-updated', found.executablePath)
      stepMessage.value = '已自动检测到浏览器并保存。'
    } else {
      stepMessage.value = '未在本机默认路径找到 Chrome/Edge，可点击「下载内置浏览器」。'
    }
  } catch (err) {
    stepMessage.value = `检测失败：${err instanceof Error ? err.message : String(err)}`
  } finally {
    busy.value = ''
  }
}

async function downloadBrowser() {
  if (busy.value) return
  busy.value = 'browser-download'
  stepMessage.value = ''
  try {
    const executablePath = (await electron.ipcRenderer.invoke('ux-download-browser')) as string
    if (executablePath) {
      await electron.ipcRenderer.invoke('ux-save-browser', { executablePath })
      browserPath.value = executablePath
      emit('browser-updated', executablePath)
      stepMessage.value = '内置浏览器下载并保存成功。'
    }
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err)
    if (!msg.includes('USER_CANCELLED')) {
      stepMessage.value = `下载未完成：${msg}`
    }
  } finally {
    busy.value = ''
  }
}

async function openLoginAssistant() {
  if (busy.value) return
  busy.value = 'login-open'
  stepMessage.value = ''
  try {
    await electron.ipcRenderer.invoke('login-with-cookie-assistant')
    await checkLogin()
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err)
    if (!msg.includes('cancel')) {
      stepMessage.value = `登录助手已关闭：${msg}`
    }
  } finally {
    busy.value = ''
  }
}

async function checkLogin() {
  busy.value = 'login-check'
  try {
    const status = (await electron.ipcRenderer.invoke('check-boss-login-status')) as {
      status?: string
    } | null
    const ok = status?.status === 'valid'
    loginReady.value = ok
    emit('login-updated', ok)
    stepMessage.value = ok ? '登录状态验证通过。' : '暂未验证通过，请确认已在登录窗口完成扫码。'
  } catch (err) {
    stepMessage.value = `检测失败：${err instanceof Error ? err.message : String(err)}`
  } finally {
    busy.value = ''
  }
}

function prevStep() {
  stepMessage.value = ''
  if (stepIndex.value > 0) stepIndex.value -= 1
}

function nextStep() {
  stepMessage.value = ''
  if (stepIndex.value < OOBE_STEPS.length - 1) stepIndex.value += 1
}

async function persistAndClose(skipped: boolean) {
  const payload = {
    completed: !skipped,
    skipped,
    completedAt: Date.now(),
    preferredMode: preferredMode.value
  }
  try {
    await electron.ipcRenderer.invoke('oobe-save-state', payload)
  } catch {
    // non-fatal
  }
  emit('complete', {
    skipped,
    preferredMode: preferredMode.value,
    goal: {
      runMode: preferredMode.value,
      titles: parsedTitles.value,
      cities: [...selectedCities.value]
    }
  })
  emit('update:modelValue', false)
}

function handleSkip() {
  void persistAndClose(true)
}

function handleFinish() {
  void persistAndClose(false)
}

function handleDialogVisibility(val: boolean) {
  if (!val) {
    void persistAndClose(true)
  }
}
</script>

<style scoped lang="scss">
.oobe-steps {
  margin-bottom: 20px;
}

.oobe-body {
  min-height: 240px;
}

.oobe-step {
  h3 {
    margin: 0 0 8px;
    font-size: 16px;
  }
}

.oobe-lead {
  margin: 0 0 16px;
  font-size: 13px;
  color: var(--el-text-color-secondary);
  line-height: 1.6;
}

.oobe-choice-list {
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.oobe-actions-row {
  margin-top: 14px;
  display: flex;
  flex-wrap: wrap;
  gap: 10px;
}

.oobe-note {
  margin: 10px 0 0;
  font-size: 12px;
  color: var(--el-text-color-secondary);
}

.oobe-field {
  margin-bottom: 16px;

  label {
    display: block;
    margin-bottom: 6px;
    font-size: 13px;
    font-weight: 500;
  }
}

.oobe-city-chips {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;

  :deep(.el-button + .el-button) {
    margin-left: 0;
  }
}

.oobe-summary {
  list-style: none;
  margin: 0;
  padding: 0;
  border: 1px solid var(--el-border-color-light);
  border-radius: 8px;
  overflow: hidden;

  li {
    display: flex;
    justify-content: space-between;
    gap: 16px;
    padding: 10px 14px;
    font-size: 13px;
    border-bottom: 1px solid var(--el-border-color-lighter);

    &:last-child {
      border-bottom: none;
    }

    span {
      color: var(--el-text-color-secondary);
    }
  }
}

.oobe-footer {
  display: flex;
  align-items: center;
  justify-content: space-between;
}

.oobe-footer__nav {
  display: flex;
  gap: 8px;
}
</style>
