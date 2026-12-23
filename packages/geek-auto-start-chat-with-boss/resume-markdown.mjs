/**
 * 简历内容 → Markdown 投影（纯函数，无 Node/Electron 依赖）。
 *
 * 提交给大模型的投影刻意排除联系方式、生日、性别、籍贯、政治面貌与期望城市/薪资，
 * 并可选对自由文本中的手机号/邮箱/身份证号做 PII 脱敏。
 */

const trimmed = (value) => (typeof value === 'string' ? value.trim() : '')

const PHONE_RE = /(?<!\d)(?:\+?86[- ]?)?1[3-9]\d{9}(?!\d)/g
const EMAIL_RE = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g
const ID_CARD_RE = /(?<!\d)[1-9]\d{5}(?:19|20)\d{2}(?:0[1-9]|1[0-2])(?:0[1-9]|[12]\d|3[01])\d{3}[\dXx](?!\d)/g

/** 清理自由文本中误写的手机号、邮箱与 18 位身份证号，防止泄露给大模型。 */
export function redactResumePiiText(text) {
  if (typeof text !== 'string' || !text) return ''
  return text
    .replace(EMAIL_RE, '[邮箱已隐藏]')
    .replace(ID_CARD_RE, '[证件号已隐藏]')
    .replace(PHONE_RE, '[手机号已隐藏]')
}

function kv(label, value, { redactPii = false } = {}) {
  const raw = trimmed(value)
  if (!raw) return ''
  const text = redactPii ? redactResumePiiText(raw) : raw
  return `${label}\n${text}`
}

function formatTimeRange(start, end) {
  const from = trimmed(start)
  const to = trimmed(end)
  if (from && to) return `${from} 至 ${to}`
  if (from) return `${from} 至今`
  if (to) return `至 ${to}`
  return ''
}

function formatWorkSection(content, opts) {
  const items = (content.geekWorkExpList ?? [])
    .filter((item) => trimmed(item.company))
    .map((item) => {
      const info = [
        kv('职务', item.positionName, opts),
        kv('任职时间', formatTimeRange(item.startYearMon, item.endYearMon)),
        kv('工作描述', item.workDescription, opts),
        kv('工作业绩', item.performance, opts)
      ].filter(Boolean)
      return [`## ${trimmed(item.company)}`, ...info].join('\n\n')
    })
  return items.length ? '# 工作经历\n' + items.join('\n\n') : ''
}

function formatProjectSection(content, opts) {
  const items = (content.geekProjExpList ?? [])
    .filter((item) => trimmed(item.name))
    .map((item) => {
      const info = [
        kv('项目角色', item.roleName, opts),
        kv('项目时间', formatTimeRange(item.startYearMon, item.endYearMon)),
        kv('项目描述', item.projectDescription, opts),
        kv('项目业绩', item.performance, opts)
      ].filter(Boolean)
      return [`## ${trimmed(item.name)}`, ...info].join('\n\n')
    })
  return items.length ? '# 项目经历\n' + items.join('\n\n') : ''
}

function formatEducationSection(content, opts) {
  const items = (content.educationList ?? [])
    .filter((item) => trimmed(item.school))
    .map((item) => {
      const info = [
        kv('学历', item.degree, opts),
        kv('专业', item.major, opts),
        kv('就读时间', formatTimeRange(item.startYear, item.endYear)),
        kv('在校经历', item.inSchoolDescription, opts)
      ].filter(Boolean)
      return [`## ${trimmed(item.school)}`, ...info].join('\n\n')
    })
  return items.length ? '# 教育经历\n' + items.join('\n\n') : ''
}

/**
 * 提交给大模型的简历投影（不含联系方式/生日/性别/籍贯/政治面貌/期望薪资与城市，
 * 且自动脱敏自由文本中的手机号、邮箱与身份证号）。
 */
export function formatResumeForLlm(content) {
  if (!content || typeof content !== 'object') return ''
  const opts = { redactPii: true }
  const basicInfo = [
    kv('# 姓名', content.name),
    kv('# 工作年限', content.workYearDesc, opts),
    kv('# 参加工作时间', content.workStartYearMon),
    kv('# 期望职位', content.expectJob, opts),
    kv('# 个人优势', content.userDescription, opts)
  ].filter(Boolean)
  return [
    basicInfo.join('\n\n'),
    formatWorkSection(content, opts),
    formatProjectSection(content, opts),
    formatEducationSection(content, opts)
  ]
    .filter(Boolean)
    .join('\n\n')
}

/** 导出用的完整投影（保留全部字段） */
export function formatResumeForExport(content) {
  if (!content || typeof content !== 'object') return ''
  const salary = (content.expectSalary ?? [])
    .map((item) => trimmed(item))
    .filter(Boolean)
    .join(' - ')
  const basicInfo = [
    kv('# 姓名', content.name),
    kv('# 生日', content.birthday),
    kv('# 期望职位', content.expectJob),
    kv('# 期望城市', content.expectCity),
    kv('# 期望薪资', salary),
    kv('# 工作年限', content.workYearDesc),
    kv('# 参加工作时间', content.workStartYearMon),
    kv('# 邮箱', content.email),
    kv('# 电话', content.phone),
    kv('# 性别', content.gender),
    kv('# 微信号', content.wechat),
    kv('# 籍贯', content.hometown),
    kv('# 政治面貌', content.politicalStatus),
    kv('# 个人优势', content.userDescription)
  ].filter(Boolean)
  return [
    basicInfo.join('\n\n'),
    formatWorkSection(content, {}),
    formatProjectSection(content, {}),
    formatEducationSection(content, {})
  ]
    .filter(Boolean)
    .join('\n\n')
}

export function formatResumeJsonToMarkdown(resume) {
  return formatResumeForLlm(resume?.content)
}

export function formatResumeEntryToMarkdown(entry) {
  return formatResumeForLlm(entry?.content)
}

export function isResumeContentValid(content) {
  return Boolean(
    content?.geekWorkExpList?.[0]?.company?.trim() &&
      content?.geekProjExpList?.[0]?.name?.trim()
  )
}

/** 把所有「启用」且有效的简历拼成模型输入；每条用 `# 简历：别名` 分节。 */
export function formatResumesForLlm(entries) {
  return (Array.isArray(entries) ? entries : [])
    .filter((entry) => entry?.enabled !== false && isResumeContentValid(entry?.content))
    .map((entry) => {
      const markdown = formatResumeForLlm(entry?.content)
      if (!markdown) return ''
      const alias = String(entry?.alias ?? entry?.name ?? '').trim() || '未命名简历'
      return `# 简历：${alias}\n\n${markdown}`
    })
    .filter(Boolean)
    .join('\n\n')
}
