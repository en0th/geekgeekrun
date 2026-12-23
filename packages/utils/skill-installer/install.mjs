import fs from 'node:fs'
import path from 'node:path'
import { BUNDLED_SKILLS, BUNDLED_SKILL_VERSION } from './bundled.mjs'
import { scanTool } from './scan.mjs'
import { withManagedMarker } from './version.mjs'
import {
  findSkillTool,
  getToolPaths,
  isSkillToolId,
  isToolSupportedOnPlatform,
  resolveSkillHome
} from './tools.mjs'

let cancelRequested = false

export function requestSkillInstallCancel() {
  cancelRequested = true
}

function writeFileAtomic(filePath, content) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true })
  const tempPath = `${filePath}.tmp-${process.pid}-${Date.now()}`
  fs.writeFileSync(tempPath, content, 'utf8')
  try {
    fs.renameSync(tempPath, filePath)
  } catch {
    fs.rmSync(filePath, { force: true })
    fs.renameSync(tempPath, filePath)
  }
}

function readTraeConfig(configPath) {
  if (!fs.existsSync(configPath)) return {}
  let raw
  try {
    raw = fs.readFileSync(configPath, 'utf8').replace(/^\uFEFF/, '')
  } catch (err) {
    throw new Error(`读取 skill-config.json 失败：${err.message}`)
  }
  try {
    const value = JSON.parse(raw)
    return value && typeof value === 'object' && !Array.isArray(value) ? value : {}
  } catch {
    throw new Error('skill-config.json 不是合法 JSON，已保留原文件')
  }
}

function managedSkillsOf(config) {
  return config.managedSkills &&
    typeof config.managedSkills === 'object' &&
    !Array.isArray(config.managedSkills)
    ? config.managedSkills
    : {}
}

function mergeTraeSkillConfig(configPath, skillNames) {
  const config = readTraeConfig(configPath)
  const managed = managedSkillsOf(config)
  for (const name of skillNames) managed[name] = 'user_upload'
  config.managedSkills = managed
  writeFileAtomic(configPath, `${JSON.stringify(config, null, 2)}\n`)
}

function removeTraeSkillConfig(configPath, skillNames) {
  if (!fs.existsSync(configPath)) return
  const config = readTraeConfig(configPath)
  const managed = managedSkillsOf(config)
  for (const name of skillNames) delete managed[name]
  config.managedSkills = managed
  writeFileAtomic(configPath, `${JSON.stringify(config, null, 2)}\n`)
}

function resolveAction(status, force, allowDowngrade) {
  if (status === 'appOutdated') return allowDowngrade ? 'upgrade' : 'noop'
  if (force) return status === 'not-installed' || status === 'unknown' ? 'install' : 'upgrade'
  if (status === 'installed') return 'noop'
  if (status === 'outdated') return 'upgrade'
  return 'install'
}

export async function installSkills(toolIds, options = {}) {
  const home = options.home ?? resolveSkillHome()
  const platform = options.platform ?? process.platform
  const forceToolIds = options.forceToolIds ?? []
  const allowDowngradeIds = options.allowDowngradeIds ?? []
  cancelRequested = false

  const ids = Array.from(
    new Set(
      (toolIds ?? [])
        .filter(isSkillToolId)
        .filter((id) => isToolSupportedOnPlatform(findSkillTool(id), platform))
    )
  )
  const results = []

  for (let index = 0; index < ids.length; index += 1) {
    if (cancelRequested) break
    const toolId = ids[index]
    const tool = findSkillTool(toolId)
    const state = scanTool(home, toolId, platform)
    const action = resolveAction(
      state.status,
      forceToolIds.includes(toolId),
      allowDowngradeIds.includes(toolId)
    )
    try {
      if (action !== 'noop') {
        const paths = getToolPaths(home, tool, platform)
        if (paths.configPath) {
          mergeTraeSkillConfig(
            paths.configPath,
            BUNDLED_SKILLS.map((s) => s.name)
          )
        }
        for (const skill of BUNDLED_SKILLS) {
          writeFileAtomic(
            path.join(paths.skillDir, skill.name, 'SKILL.md'),
            withManagedMarker(skill.content)
          )
        }
      }
      results.push({
        toolId,
        label: tool.label,
        action,
        status: 'success',
        previousVersion: state.installedVersion,
        version: BUNDLED_SKILL_VERSION
      })
    } catch (err) {
      results.push({
        toolId,
        label: tool.label,
        action,
        status: 'failed',
        previousVersion: state.installedVersion,
        version: BUNDLED_SKILL_VERSION,
        error: err instanceof Error ? err.message : String(err)
      })
    }
  }
  return results
}

export async function deleteSkills(toolIds, options = {}) {
  const home = options.home ?? resolveSkillHome()
  const platform = options.platform ?? process.platform
  cancelRequested = false

  const ids = Array.from(
    new Set(
      (toolIds ?? [])
        .filter(isSkillToolId)
        .filter((id) => isToolSupportedOnPlatform(findSkillTool(id), platform))
    )
  )
  const results = []

  for (const toolId of ids) {
    if (cancelRequested) break
    const tool = findSkillTool(toolId)
    try {
      const paths = getToolPaths(home, tool, platform)
      if (paths.configPath) {
        removeTraeSkillConfig(
          paths.configPath,
          BUNDLED_SKILLS.map((s) => s.name)
        )
      }
      for (const skill of BUNDLED_SKILLS) {
        fs.rmSync(path.join(paths.skillDir, skill.name), { recursive: true, force: true })
      }
      results.push({ toolId, label: tool.label, status: 'success' })
    } catch (err) {
      results.push({
        toolId,
        label: tool.label,
        status: 'failed',
        error: err instanceof Error ? err.message : String(err)
      })
    }
  }
  return results
}
