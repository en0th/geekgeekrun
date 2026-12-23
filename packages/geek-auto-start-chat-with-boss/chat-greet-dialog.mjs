import { sleep } from '@geekgeekrun/utils/sleep.mjs'

/**
 * 「已向BOSS发送消息」弹窗关闭逻辑。
 *
 * 同时兼容 BOSS 线上新版类名（`.zp-start-chat-greet-dialog`）与旧版/mock 类名（`.greet-boss-dialog`），
 * 防止开聊后遮罩弹窗阻塞后续岗位点击。
 */
export const CHAT_GREET_DIALOG_SELECTOR =
  '.greet-boss-dialog, .zp-start-chat-greet-dialog'

// BOSS 线上：底部「留在此页」（排除主按钮「继续沟通」）
export const CHAT_GREET_DIALOG_STAY_SELECTOR =
  '.zp-start-chat-greet-dialog .zp-start-chat-greet-footer .zp-start-chat-greet-btn:not(.zp-start-chat-greet-btn-primary)'
// BOSS 线上：右上角关闭
export const CHAT_GREET_DIALOG_LIVE_CLOSE_SELECTOR =
  '.zp-start-chat-greet-dialog .zp-start-chat-greet-close'
// 旧版 / mock 站点
export const CHAT_GREET_DIALOG_MOCK_CLOSE_SELECTOR =
  '.greet-boss-dialog .greet-boss-footer .cancel-btn'

export const CHAT_GREET_DIALOG_CLOSE_SELECTOR = [
  CHAT_GREET_DIALOG_STAY_SELECTOR,
  CHAT_GREET_DIALOG_LIVE_CLOSE_SELECTOR,
  CHAT_GREET_DIALOG_MOCK_CLOSE_SELECTOR
].join(', ')

/**
 * 关闭「已向BOSS发送消息」弹窗；返回是否找到并点击了关闭按钮。
 * 适配 Puppeteer 24 的 `waitForFunction(fn, options, ...args)` 签名，并释放 ElementHandle。
 *
 * @param {any} page
 * @param {{ wait?: boolean, timeout?: number, clickElement?: (page: any, el: any) => Promise<void>, waitMs?: number }} [options]
 */
export async function closeChatGreetDialog(
  page,
  {
    wait = false,
    timeout = 5000,
    clickElement = (_p, el) => el.click(),
    waitMs = 500
  } = {}
) {
  if (wait) {
    const appeared = await page.waitForSelector(CHAT_GREET_DIALOG_SELECTOR, { timeout }).catch(() => null)
    await appeared?.dispose?.().catch(() => {})
  }
  const closeButton =
    (await page.$(CHAT_GREET_DIALOG_STAY_SELECTOR)) ??
    (await page.$(CHAT_GREET_DIALOG_LIVE_CLOSE_SELECTOR)) ??
    (await page.$(CHAT_GREET_DIALOG_MOCK_CLOSE_SELECTOR))
  if (!closeButton) return false

  try {
    await clickElement(page, closeButton)
  } finally {
    await closeButton.dispose?.().catch(() => {})
  }
  if (waitMs > 0) await sleep(waitMs)
  await page
    .waitForFunction(
      (selector) => !document.querySelector(selector),
      { timeout: 3000 },
      CHAT_GREET_DIALOG_SELECTOR
    )
    .catch(() => {})
  return true
}
