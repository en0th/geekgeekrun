<template>
  <el-config-provider :locale="zhCn">
    <Suspense>
      <RouterView />
    </Suspense>
    <!--
      macOS 非 Sheet 模态子窗口打开期间，父窗口铺一层透明遮罩：
      点击只把焦点交还子窗口，不触发父页面交互，也不穿透到后方窗口。
    -->
    <div
      v-if="modalParentInputBlocked"
      class="ggr-parent-blocker"
      data-testid="modal-parent-blocker"
      aria-hidden="true"
      @pointerdown.prevent.stop="focusModalChildWindow"
      @mousedown.prevent.stop
      @mouseup.prevent.stop
      @click.prevent.stop
      @dblclick.prevent.stop
      @contextmenu.prevent.stop
      @wheel.prevent.stop
      @touchstart.prevent.stop
      @touchend.prevent.stop
    ></div>
  </el-config-provider>
</template>

<script setup lang="ts">
import { ElConfigProvider } from 'element-plus'
import zhCn from 'element-plus/dist/locale/zh-cn.mjs'
import { onBeforeUnmount, onMounted, ref } from 'vue'

const modalParentInputBlocked = ref(false)
let stopListeningParentInputBlocked: (() => void) | null = null

function focusModalChildWindow(): void {
  void window.api?.modalChild?.focus()
}

onMounted(() => {
  stopListeningParentInputBlocked =
    window.api?.modalChild?.onParentInputBlocked((blocked) => {
      modalParentInputBlocked.value = blocked
    }) ?? null
})

onBeforeUnmount(() => {
  stopListeningParentInputBlocked?.()
  stopListeningParentInputBlocked = null
})
</script>

<style scoped>
.ggr-parent-blocker {
  position: fixed;
  inset: 0;
  z-index: 2147483647;
  background: transparent;
  cursor: default;
}
</style>
