import fs from 'node:fs'
import path from 'node:path'
import { writeJsonAtomicSync } from '@geekgeekrun/utils/atomic-json.mjs'
import {
  configFolderPath,
  ensureConfigFileExist
} from '@geekgeekrun/geek-auto-start-chat-with-boss/runtime-file-utils.mjs'
import {
  MAX_RESUME_ALIAS_LENGTH,
  MAX_RESUME_COUNT,
  normalizeResumeFile,
  pickEnabledResumes,
  removeResumeEntry
} from '../../common/utils/resume-core.mjs'
import type { ResumeEntry } from '../../common/utils/resume'

/**
 * 多简历库 v2 安全原子读写（最多 20 份）。
 * 文件损坏时只抛错不删原文件，写入统一走 writeJsonAtomicSync。
 */
export const resumeFilePath = path.join(configFolderPath, 'resumes.json')

export class ResumeFileCorruptError extends Error {
  readonly filePath: string

  constructor(filePath: string, cause?: unknown) {
    super(`简历文件无法解析：${filePath}`)
    this.name = 'ResumeFileCorruptError'
    this.filePath = filePath
    if (cause) this.cause = cause
  }
}

export function readResumeFileSafe(filePath: string = resumeFilePath): ResumeEntry[] {
  let raw: string
  try {
    raw = fs.readFileSync(filePath, 'utf-8')
  } catch (err) {
    if ((err as NodeJS.ErrnoException)?.code === 'ENOENT') return []
    throw err
  }
  if (!raw.trim()) return []
  let parsed: unknown
  try {
    parsed = JSON.parse(raw)
  } catch (err) {
    throw new ResumeFileCorruptError(filePath, err)
  }
  if (!Array.isArray(parsed)) {
    throw new ResumeFileCorruptError(filePath)
  }
  return normalizeResumeFile(parsed)
}

export function writeResumeEntries(
  entries: ResumeEntry[],
  filePath: string = resumeFilePath
): ResumeEntry[] {
  const normalized = normalizeResumeFile(entries)
  if (normalized.length > MAX_RESUME_COUNT) {
    throw new Error('TOO_MANY_RESUMES')
  }
  if (filePath === resumeFilePath) {
    ensureConfigFileExist()
  } else {
    fs.mkdirSync(path.dirname(filePath), { recursive: true })
  }
  writeJsonAtomicSync(filePath, normalized)
  return normalized
}

export function saveResumeEntry(
  entry: ResumeEntry,
  filePath: string = resumeFilePath
): ResumeEntry[] {
  const current = readResumeFileSafe(filePath)
  const stamped: ResumeEntry = {
    ...entry,
    schemaVersion: 2,
    name: entry.alias || entry.name,
    updatedAt: Date.now()
  }
  const index = current.findIndex((item) => item.id === stamped.id)
  const next =
    index >= 0 ? current.map((item, i) => (i === index ? stamped : item)) : [...current, stamped]
  return writeResumeEntries(next, filePath)
}

export function saveAllResumes(
  entries: ResumeEntry[],
  filePath: string = resumeFilePath
): ResumeEntry[] {
  return writeResumeEntries(entries, filePath)
}

export function setResumeEnabled(
  id: string,
  enabled: boolean,
  filePath: string = resumeFilePath
): ResumeEntry[] {
  const current = readResumeFileSafe(filePath)
  const index = current.findIndex((entry) => entry.id === id)
  if (index < 0) throw new Error('RESUME_NOT_FOUND')
  const next = current.map((entry, i) =>
    i === index ? { ...entry, enabled: enabled === true } : entry
  )
  return writeResumeEntries(next, filePath)
}

export function renameResume(
  id: string,
  alias: string,
  filePath: string = resumeFilePath
): ResumeEntry[] {
  const trimmedAlias = typeof alias === 'string' ? alias.trim() : ''
  if (!trimmedAlias) throw new Error('EMPTY_ALIAS')
  if (trimmedAlias.length > MAX_RESUME_ALIAS_LENGTH) throw new Error('ALIAS_TOO_LONG')
  const current = readResumeFileSafe(filePath)
  const index = current.findIndex((entry) => entry.id === id)
  if (index < 0) throw new Error('RESUME_NOT_FOUND')
  const next = current.map((entry, i) =>
    i === index ? { ...entry, alias: trimmedAlias, name: trimmedAlias, updatedAt: Date.now() } : entry
  )
  return writeResumeEntries(next, filePath)
}

export function deleteResume(
  id: string,
  filePath: string = resumeFilePath
): ResumeEntry[] {
  return writeResumeEntries(removeResumeEntry(readResumeFileSafe(filePath), id), filePath)
}

export function readFirstResume(filePath: string = resumeFilePath): ResumeEntry | null {
  return readResumeFileSafe(filePath)[0] ?? null
}

export function readEnabledResumes(filePath: string = resumeFilePath): ResumeEntry[] {
  return pickEnabledResumes(readResumeFileSafe(filePath))
}
