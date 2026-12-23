import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

export const SKILL_TOOL_IDS = Object.freeze([
  'trae',
  'trae-cn',
  'qoder',
  'qoder-cn',
  'openclaw',
  'claude',
  'chatgpt',
  'workbuddy',
  'codebuddy',
  'deepseek-harness',
  'kimi',
  'qwenwork',
  'glm',
  'minimax',
  'doubao',
  'namiwork',
  'cursor',
  'cherry-studio'
])

export const SKILL_TOOLS = Object.freeze([
  { id: 'trae', label: 'Trae', dataDirName: '.trae', configFileName: 'skill-config.json' },
  { id: 'trae-cn', label: 'Trae CN', dataDirName: '.trae-cn', configFileName: 'skill-config.json' },
  { id: 'qoder', label: 'Qoder', dataDirName: '.qoder' },
  { id: 'qoder-cn', label: 'Qoder CN', dataDirName: '.qoder-cn' },
  { id: 'openclaw', label: 'OpenClaw', dataDirName: '.openclaw' },
  { id: 'claude', label: 'Claude', dataDirName: '.claude' },
  { id: 'chatgpt', label: 'ChatGPT / Codex', dataDirName: '.agents' },
  { id: 'workbuddy', label: 'WorkBuddy', dataDirName: '.workbuddy' },
  { id: 'codebuddy', label: 'CodeBuddy', dataDirName: '.codebuddy' },
  { id: 'deepseek-harness', label: 'DeepSeek Harness', dataDirName: '.dsh' },
  { id: 'kimi', label: 'Kimi', dataDirName: '.kimi', platforms: Object.freeze(['win32', 'darwin']) },
  { id: 'qwenwork', label: '千问办公', dataDirName: '.qwenworkcn' },
  { id: 'glm', label: 'GLM / ZCode', dataDirName: '.zcode' },
  { id: 'minimax', label: 'MiniMax', dataDirName: '.minimax', platforms: Object.freeze(['win32', 'darwin']) },
  { id: 'doubao', label: '豆包工作', dataDirName: '.doubaowork', platforms: Object.freeze(['win32', 'darwin']) },
  { id: 'namiwork', label: 'NamiWork', dataDirName: '.namiwork' },
  { id: 'cursor', label: 'Cursor', dataDirName: '.cursor' },
  { id: 'cherry-studio', label: 'Cherry Studio', dataDirName: 'CherryStudio' }
])

export function resolveSkillHome(env = process.env) {
  const override = env.GEEKGEEKRUN_SKILL_HOME?.trim()
  return override ? path.resolve(override) : os.homedir()
}

function resolveKimiDesktopPaths(home, platform = process.platform) {
  const customHome = path.resolve(home) !== path.resolve(os.homedir())
  const appData =
    platform === 'win32'
      ? process.env.APPDATA && !customHome
        ? process.env.APPDATA
        : path.join(home, 'AppData', 'Roaming')
      : path.join(home, 'Library', 'Application Support')
  const dataDir = path.join(appData, 'kimi-desktop', 'daimon-share', 'daimon')
  return { dataDir, skillDir: path.join(dataDir, 'skills'), configPath: null }
}

function resolveCherryStudioPaths(home, platform = process.platform) {
  const customHome = path.resolve(home) !== path.resolve(os.homedir())
  let appData
  if (platform === 'win32') {
    appData =
      process.env.APPDATA && !customHome
        ? process.env.APPDATA
        : path.join(home, 'AppData', 'Roaming')
  } else if (platform === 'darwin') {
    appData = path.join(home, 'Library', 'Application Support')
  } else {
    appData =
      process.env.XDG_CONFIG_HOME && !customHome
        ? process.env.XDG_CONFIG_HOME
        : path.join(home, '.config')
  }
  const dataDir = path.join(appData, 'CherryStudio', 'Data')
  return { dataDir, skillDir: path.join(dataDir, 'Skills'), configPath: null }
}

function resolveDoubaoPaths(home, platform = process.platform) {
  const override = process.env.DOUBAO_SKILLS_DIR?.trim()
  if (override) {
    const skillDir = path.resolve(override)
    return { dataDir: path.dirname(skillDir), skillDir, configPath: null }
  }
  if (path.resolve(home) !== path.resolve(os.homedir())) {
    const dataDir = path.join(home, '.doubaowork')
    return {
      dataDir,
      skillDir: path.join(dataDir, 'agent_mode', 'workspace', '.user_skills'),
      configPath: null
    }
  }
  const dataDir =
    platform === 'win32'
      ? path.join(
          process.env.LOCALAPPDATA || path.join(home, 'AppData', 'Local'),
          'DoubaoWork',
          'User Data',
          'Default'
        )
      : path.join(home, 'Library', 'Application Support', 'DoubaoWork', 'Default')
  return {
    dataDir,
    skillDir: path.join(dataDir, '.doubaowork', 'agent_mode', 'workspace', '.user_skills'),
    configPath: null
  }
}

function resolveNamiworkPaths(home) {
  const candidates = [path.join(home, '.namiwork'), path.join(home, '.namwork')]
  const dataDir = candidates.find((dir) => fs.existsSync(dir)) ?? candidates[0]
  return {
    dataDir,
    skillDir: path.join(dataDir, 'engine', '.claude', 'skills'),
    configPath: null
  }
}

export function isToolSupportedOnPlatform(tool, platform = process.platform) {
  return !tool?.platforms || tool.platforms.includes(platform)
}

export function getSupportedSkillTools(platform = process.platform) {
  return SKILL_TOOLS.filter((tool) => isToolSupportedOnPlatform(tool, platform))
}

export function getToolPaths(home, tool, platform = process.platform) {
  if (tool.id === 'doubao') return resolveDoubaoPaths(home, platform)
  if (tool.id === 'namiwork') return resolveNamiworkPaths(home)
  if (tool.id === 'kimi') return resolveKimiDesktopPaths(home, platform)
  if (tool.id === 'cherry-studio') return resolveCherryStudioPaths(home, platform)
  const dataDir = path.join(home, tool.dataDirName)
  return {
    dataDir,
    skillDir: path.join(dataDir, 'skills'),
    configPath: tool.configFileName ? path.join(dataDir, tool.configFileName) : null
  }
}

export function isSkillToolId(value) {
  return typeof value === 'string' && SKILL_TOOL_IDS.includes(value)
}

export function findSkillTool(id) {
  const tool = SKILL_TOOLS.find((item) => item.id === id)
  if (!tool) throw new Error(`unknown skill tool: ${id}`)
  return tool
}
