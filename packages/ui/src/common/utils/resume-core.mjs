import {
  formatResumeEntryToMarkdown,
  formatResumeForExport,
  formatResumeForLlm,
  formatResumeJsonToMarkdown,
  formatResumesForLlm,
  isResumeContentValid
} from '@geekgeekrun/geek-auto-start-chat-with-boss/resume-markdown.mjs'

export const MAX_RESUME_COUNT = 20
export const MAX_RESUME_ALIAS_LENGTH = 30
export const DEFAULT_RESUME_ALIAS = '简历1'

const asString = (value) => (typeof value === 'string' ? value : '')

const asTimestamp = (value) => {
  if (typeof value === 'number' && Number.isFinite(value)) return value
  const numeric = Number(value)
  return Number.isFinite(numeric) ? numeric : 0
}

const asSalaryText = (value) => {
  if (typeof value === 'string') return value
  if (typeof value === 'number' && Number.isFinite(value)) return String(value)
  return ''
}

function normalizeSalary(value) {
  if (!Array.isArray(value)) return ['', '']
  return [asSalaryText(value[0]), asSalaryText(value[1])]
}

function normalizeWorkExp(raw) {
  const source = raw && typeof raw === 'object' ? raw : {}
  return {
    company: asString(source.company),
    positionName: asString(source.positionName),
    startYearMon: asString(source.startYearMon),
    endYearMon: asString(source.endYearMon),
    performance: asString(source.performance),
    workDescription: asString(source.workDescription)
  }
}

function normalizeProjExp(raw) {
  const source = raw && typeof raw === 'object' ? raw : {}
  return {
    name: asString(source.name),
    startYearMon: asString(source.startYearMon),
    endYearMon: asString(source.endYearMon),
    roleName: asString(source.roleName),
    projectDescription: asString(source.projectDescription),
    performance: asString(source.performance)
  }
}

function normalizeEducation(raw) {
  const source = raw && typeof raw === 'object' ? raw : {}
  return {
    school: asString(source.school),
    degree: asString(source.degree),
    startYear: asString(source.startYear),
    endYear: asString(source.endYear),
    major: asString(source.major),
    inSchoolDescription: asString(source.inSchoolDescription)
  }
}

export function normalizeResumeContent(raw) {
  const source = raw && typeof raw === 'object' ? raw : {}
  const workList = Array.isArray(source.geekWorkExpList) ? source.geekWorkExpList : []
  const projList = Array.isArray(source.geekProjExpList) ? source.geekProjExpList : []
  const educationList = Array.isArray(source.educationList) ? source.educationList : []
  return {
    ...source,
    name: asString(source.name),
    workYearDesc: asString(source.workYearDesc),
    expectJob: asString(source.expectJob),
    userDescription: asString(source.userDescription),
    expectSalary: normalizeSalary(source.expectSalary),
    geekWorkExpList: workList.map(normalizeWorkExp),
    geekProjExpList: projList.map(normalizeProjExp),
    birthday: asString(source.birthday),
    expectCity: asString(source.expectCity),
    email: asString(source.email),
    phone: asString(source.phone),
    workStartYearMon: asString(source.workStartYearMon),
    gender: asString(source.gender),
    wechat: asString(source.wechat),
    hometown: asString(source.hometown),
    politicalStatus: asString(source.politicalStatus),
    educationList: educationList.map(normalizeEducation)
  }
}

function normalizeImportMeta(raw) {
  if (!raw || typeof raw !== 'object') return undefined
  return {
    fileNames: Array.isArray(raw.fileNames)
      ? raw.fileNames.map((name) => asString(name)).filter(Boolean)
      : [],
    parsedAt: asTimestamp(raw.parsedAt),
    model: asString(raw.model)
  }
}

export function normalizeResumeEntry(raw, index) {
  if (!raw || typeof raw !== 'object') return null
  const hasContent = raw.content && typeof raw.content === 'object'
  const looksLikeContent =
    Object.hasOwn(raw, 'geekWorkExpList') || Object.hasOwn(raw, 'geekProjExpList')
  if (!hasContent && !looksLikeContent) return null
  const content = normalizeResumeContent(hasContent ? raw.content : raw)
  const alias =
    asString(raw.alias).trim() ||
    asString(raw.name).trim() ||
    content.name.trim() ||
    (index === 0 ? DEFAULT_RESUME_ALIAS : `简历${index + 1}`)
  const createdAt = asTimestamp(raw.createdAt ?? raw.updateTime)
  const updatedAt = asTimestamp(raw.updatedAt ?? raw.updateTime ?? createdAt)
  const importMeta = normalizeImportMeta(raw.importMeta)
  return {
    schemaVersion: 2,
    id: asString(raw.id).trim() || `legacy-${index}`,
    alias,
    name: alias,
    enabled: raw.enabled !== false,
    content,
    createdAt,
    updatedAt,
    source: raw.source === 'import' ? 'import' : 'manual',
    ...(importMeta ? { importMeta } : {})
  }
}

export function normalizeResumeFile(raw) {
  const list = Array.isArray(raw) ? raw : []
  const entries = []
  list.forEach((item, index) => {
    const entry = normalizeResumeEntry(item, index)
    if (entry) entries.push(entry)
  })
  return entries
}

export function pickEnabledResumes(entries) {
  return (Array.isArray(entries) ? entries : []).filter((entry) => entry?.enabled !== false)
}

export function checkIsResumeContentValid(resumeItem) {
  return isResumeContentValid(resumeItem?.content)
}

export function hasValidEnabledResume(entries) {
  return pickEnabledResumes(entries).some((entry) => Boolean(checkIsResumeContentValid(entry)))
}

export function removeResumeEntry(entries, id) {
  if (!Array.isArray(entries)) return []
  return entries.filter((entry) => entry.id !== id)
}

export function createResumeId(prefix = 'rs_') {
  const webCrypto = globalThis.crypto
  if (typeof webCrypto?.randomUUID === 'function') return `${prefix}${webCrypto.randomUUID()}`
  return `${prefix}${Date.now().toString(36)}${Math.random().toString(36).slice(2, 10)}`
}

export function createResumeEntry(input = {}) {
  const now = Date.now()
  const alias = asString(input.alias).trim() || DEFAULT_RESUME_ALIAS
  return {
    schemaVersion: 2,
    id: createResumeId(),
    alias,
    name: alias,
    enabled: input.enabled !== false,
    content: normalizeResumeContent(input.content),
    createdAt: now,
    updatedAt: now,
    source: input.source === 'import' ? 'import' : 'manual',
    ...(input.importMeta ? { importMeta: input.importMeta } : {})
  }
}

export function resumeContentEnoughDetect(resumeItem) {
  return Boolean(resumeItem?.content && formatResumeForLlm(resumeItem.content)?.length > 800)
}

export {
  formatResumeEntryToMarkdown,
  formatResumeForExport,
  formatResumeForLlm,
  formatResumeJsonToMarkdown,
  formatResumesForLlm
}
