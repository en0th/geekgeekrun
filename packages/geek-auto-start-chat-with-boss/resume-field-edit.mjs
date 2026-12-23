import { redactResumePiiText } from './resume-markdown.mjs'

/**
 * 简历字段级 AI 辅助：Prompt 构造与结果规范化。
 * 纯函数，只改写给定这一段，严禁编造事实，并过滤非白名单上下文字段及 PII。
 */

export const RESUME_FIELD_EDIT_ACTIONS = Object.freeze([
  'polish',
  'simplify',
  'expand',
  'summarize',
  'custom'
])

export const RESUME_FIELD_EDIT_ACTION_LABELS = Object.freeze({
  polish: '润色',
  simplify: '简化',
  expand: '扩写',
  summarize: '总结',
  custom: 'AI 编辑'
})

export const RESUME_FIELD_EDIT_CONTEXT_KEYS = Object.freeze([
  '公司',
  '职务',
  '时间',
  '项目名称',
  '项目角色'
])

export const RESUME_FIELD_EDIT_SYSTEM_TEXT = [
  '你是中文简历编辑助手。用户会给你一段简历中的文字和一个改写要求。',
  '规则：',
  '1. 只改写用户提供的这一段文字，不要输出解释、前后缀、引号或 Markdown 代码块。',
  '2. 不得新增原文没有的事实、数字、公司、项目、时间或成果；不得改动专有名词与数字。',
  '3. 保持第一人称、书面、简洁；保留原文的换行与 "- " 列表结构。',
  '4. 输出纯文本。'
].join('\n')

function actionInstruction(action, instruction) {
  switch (action) {
    case 'polish':
      return '在不改变信息量与长度（上下浮动不超过 20%）的前提下润色措辞。'
    case 'simplify':
      return '在不丢失关键信息的前提下压缩到原文的 60% 左右。'
    case 'expand':
      return '只依据原文已陈述的事实扩写到原文的 1.5–2 倍，补充方法、范围与结果的细节表述；信息不足时宁可少写，不得虚构。'
    case 'summarize':
      return '总结为 3–5 条要点，每条以 "- " 开头，保留角色与关键成果。'
    case 'custom': {
      const custom = typeof instruction === 'string' ? instruction.trim() : ''
      if (!custom) throw new Error('CUSTOM_INSTRUCTION_REQUIRED')
      return `按以下要求改写：${custom}`
    }
    default:
      throw new Error(`UNKNOWN_FIELD_EDIT_ACTION: ${String(action)}`)
  }
}

function formatContext(context) {
  if (!context || typeof context !== 'object') return ''
  const entries = Object.entries(context)
    .filter(([key]) => RESUME_FIELD_EDIT_CONTEXT_KEYS.includes(key))
    .map(([key, value]) => [key, typeof value === 'string' ? redactResumePiiText(value.trim()) : ''])
    .filter(([, value]) => value)
    .map(([key, value]) => `${key}=${value}`)
  return entries.length ? `背景：${entries.join('；')}` : ''
}

export function buildFieldEditMessages({ action, fieldLabel, text, instruction, context }) {
  const source = typeof text === 'string' ? redactResumePiiText(text.trim()) : ''
  if (!source) throw new Error('EMPTY_TEXT')
  const parts = [
    `字段：${String(fieldLabel ?? '').trim() || '简历内容'}`,
    formatContext(context),
    `要求：${actionInstruction(action, instruction)}`,
    `原文：\n${source}`
  ].filter(Boolean)
  return [
    { role: 'system', content: RESUME_FIELD_EDIT_SYSTEM_TEXT },
    { role: 'user', content: parts.join('\n\n') }
  ]
}

export function normalizeFieldEditResult(content) {
  if (typeof content !== 'string') throw new Error('EMPTY_RESULT')
  let text = content.trim()
  const fence = text.match(/^```[a-zA-Z0-9_-]*\s*\r?\n([\s\S]*?)\r?\n?```$/)
  if (fence) text = fence[1].trim()
  text = text.replace(/^(以下是|改写结果|结果)[^\n]*?[:：]\s*/u, '')
  const quotePairs = [
    ['"', '"'],
    ['“', '”'],
    ['「', '」'],
    ['『', '』']
  ]
  for (const [open, close] of quotePairs) {
    if (text.length > 1 && text.startsWith(open) && text.endsWith(close)) {
      text = text.slice(open.length, text.length - close.length).trim()
      break
    }
  }
  if (!text) throw new Error('EMPTY_RESULT')
  return text
}
