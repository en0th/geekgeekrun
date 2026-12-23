<template>
  <div class="h-screen flex flex-col flex-items-center flex-justify-center px24px">
    <div>
      <img
        class="block"
        :class="{
          'animate__animated animate__bounce animate__repeat-3': state.phase !== 'error'
        }"
        :width="256"
        src="@renderer/../../../resources/icon.png"
      />
    </div>
    <div mt24px>愿你薪想事成</div>

    <div
      v-if="state.phase !== 'error'"
      data-testid="startup-loading"
      class="mt24px flex flex-col flex-items-center"
    >
      <div class="text-14px color-#666">{{ state.busyText || '正在启动核心服务…' }}</div>
      <div v-if="state.phase === 'slow'" class="mt8px text-12px color-#999">
        仍在启动，请稍候…
      </div>
    </div>

    <div
      v-else
      data-testid="startup-error"
      class="mt24px w100% max-w-560px flex flex-col flex-items-center"
    >
      <div class="text-14px color-#d03050 text-center">{{ state.failure.message }}</div>
      <pre
        v-if="state.failure.detail"
        class="mt12px w100% max-h-160px overflow-auto whitespace-pre-wrap break-all text-12px color-#666 bg-#f5f5f5 p12px rounded"
        >{{ state.failure.detail }}</pre
      >
      <div class="mt20px flex gap12px">
        <el-button
          type="primary"
          data-testid="startup-retry"
          :disabled="state.busy"
          @click="handleRetry"
          >重试</el-button
        >
        <el-button data-testid="startup-quit" :disabled="state.busy" @click="handleQuit"
          >退出</el-button
        >
      </div>
    </div>
  </div>
</template>

<script lang="ts" setup>
import { useRouter } from 'vue-router'
import { onMounted, onUnmounted, reactive } from 'vue'

const SLOW_HINT_MS = 3000
const router = useRouter()
const makeReactive = typeof reactive === 'function' ? reactive : (v) => v
const registerUnmount = typeof onUnmounted === 'function' ? onUnmounted : () => {}

const state = makeReactive({
  phase: 'loading',
  failure: { message: '', detail: '' },
  busy: false,
  busyText: ''
})
let slowTimer

function clearSlowTimer() {
  if (slowTimer && typeof clearTimeout === 'function') {
    clearTimeout(slowTimer)
    slowTimer = undefined
  }
}

function scheduleSlowHint() {
  clearSlowTimer()
  if (typeof setTimeout === 'function') {
    slowTimer = setTimeout(() => {
      if (state.phase === 'loading') {
        state.phase = 'slow'
      }
    }, SLOW_HINT_MS)
  }
}

function setError(message, detail) {
  clearSlowTimer()
  state.failure = {
    message: String(message || '核心服务启动失败，请重试。'),
    detail: String(detail || '')
  }
  state.phase = 'error'
}

async function enterWorkspace() {
  try {
    await electron.ipcRenderer.invoke('pre-enter-setting-ui')
  } catch (err) {
    console.log('pre-enter-setting-ui error', err)
  }
  if (typeof window !== 'undefined' && electron?.ipcRenderer?.invoke) {
    try {
      const daemonStatus = await electron.ipcRenderer.invoke('startup-daemon-status')
      if (daemonStatus && daemonStatus.ok === false) {
        setError(daemonStatus.message, daemonStatus.detail)
        return
      }
    } catch (err) {
      console.log('startup-daemon-status error', err)
    }
  }
  try {
    clearSlowTimer()
    await router.replace('/ux/auto')
  } catch (err) {
    setError('进入主界面失败，请点击重试或重启应用。', err instanceof Error ? err.message : String(err))
  }
}

async function handleRetry() {
  if (state.busy) return
  state.busy = true
  state.busyText = '正在重试连接核心服务…'
  state.failure = { message: '', detail: '' }
  state.phase = 'loading'
  scheduleSlowHint()
  try {
    if (typeof window !== 'undefined' && electron?.ipcRenderer?.invoke) {
      const result = await electron.ipcRenderer.invoke('startup-daemon-retry')
      if (result && result.ok === false) {
        setError(result.message, result.detail)
        return
      }
    }
    await enterWorkspace()
  } catch (err) {
    setError('核心服务重试失败，请再次重试或退出。', err instanceof Error ? err.message : String(err))
  } finally {
    state.busy = false
    state.busyText = ''
  }
}

async function handleQuit() {
  if (state.busy) return
  state.busy = true
  state.busyText = '正在退出…'
  try {
    await electron.ipcRenderer.invoke('exit-app-immediately')
  } catch {
    // 窗口即将关闭
  }
}

onMounted(async () => {
  scheduleSlowHint()
  await enterWorkspace()
})

registerUnmount(clearSlowTimer)
</script>
