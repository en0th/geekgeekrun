import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

import {
  BUNDLED_SKILLS,
  BUNDLED_SKILL_VERSION,
  SKILL_TOOLS,
  SKILL_TOOL_IDS,
  MANAGED_MARKER,
  getToolPaths,
  findSkillTool,
  scanSkills,
  scanTool,
  installSkills,
  deleteSkills
} from '../skill-installer/index.mjs'

test('skill-installer supports all 18 AI IDEs, cross-platform paths, BOM-safe Trae config merge, lifecycle statuses, and native ggr CLI SKILL.md', async (t) => {
  assert.equal(SKILL_TOOLS.length, 18)
  assert.equal(SKILL_TOOL_IDS.length, 18)

  // Verify bundled SKILL.md targets en0th/geekgeekrun native ggr CLI with zero telemetry
  assert.equal(BUNDLED_SKILLS.length, 1)
  assert.equal(BUNDLED_SKILLS[0].name, 'geekgeekrun-cli')
  assert.match(BUNDLED_SKILLS[0].content, /\bggr\b/)
  assert.match(BUNDLED_SKILLS[0].content, /collect|只收集/)
  assert.equal(/gtag|analytics/i.test(BUNDLED_SKILLS[0].content), false)

  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'ggr-skill-home-'))
  t.after(() => fs.rmSync(home, { recursive: true, force: true }))

  // Cross-platform path resolution checks (without touching real home)
  const cherryWin = getToolPaths(home, findSkillTool('cherry-studio'), 'win32')
  assert.match(cherryWin.skillDir, /AppData[\\/]Roaming[\\/]CherryStudio[\\/]Data[\\/]Skills$/)
  const cherryMac = getToolPaths(home, findSkillTool('cherry-studio'), 'darwin')
  assert.match(cherryMac.skillDir, /Library[\\/]Application Support[\\/]CherryStudio[\\/]Data[\\/]Skills$/)
  const cherryLinux = getToolPaths(home, findSkillTool('cherry-studio'), 'linux')
  assert.match(cherryLinux.skillDir, /\.config[\\/]CherryStudio[\\/]Data[\\/]Skills$/)
  const kimiMac = getToolPaths(home, findSkillTool('kimi'), 'darwin')
  assert.match(kimiMac.skillDir, /Library[\\/]Application Support[\\/]kimi-desktop[\\/]daimon-share[\\/]daimon[\\/]skills$/)

  // Pre-create detected tool dirs and a BOM-prefixed Trae skill-config.json
  const claudePaths = getToolPaths(home, findSkillTool('claude'), 'darwin')
  const traePaths = getToolPaths(home, findSkillTool('trae'), 'darwin')
  fs.mkdirSync(claudePaths.dataDir, { recursive: true })
  fs.mkdirSync(traePaths.dataDir, { recursive: true })
  fs.writeFileSync(
    traePaths.configPath,
    '\uFEFF' + JSON.stringify({ existingKey: true, managedSkills: { other: 'user_upload' } }, null, 2),
    'utf8'
  )

  const initialScan = scanSkills({ home, platform: 'darwin' })
  assert.equal(initialScan.bundledVersion, BUNDLED_SKILL_VERSION)
  assert.equal(initialScan.tools.length, 18)
  assert.equal(initialScan.tools.find((x) => x.id === 'claude')?.toolInstalled, true)
  assert.equal(initialScan.tools.find((x) => x.id === 'claude')?.status, 'not-installed')

  // Install into claude + trae
  const installRes = await installSkills(['claude', 'trae'], { home, platform: 'darwin' })
  assert.equal(installRes.every((r) => r.status === 'success' && r.action === 'install'), true)

  const claudeSkillFile = path.join(claudePaths.skillDir, 'geekgeekrun-cli', 'SKILL.md')
  assert.equal(fs.existsSync(claudeSkillFile), true)
  assert.match(fs.readFileSync(claudeSkillFile, 'utf8'), new RegExp(MANAGED_MARKER))

  // Verify Trae BOM-safe config merge preserved existing keys and added geekgeekrun-cli
  const traeConfigAfterInstall = JSON.parse(fs.readFileSync(traePaths.configPath, 'utf8'))
  assert.equal(traeConfigAfterInstall.existingKey, true)
  assert.equal(traeConfigAfterInstall.managedSkills.other, 'user_upload')
  assert.equal(traeConfigAfterInstall.managedSkills['geekgeekrun-cli'], 'user_upload')

  assert.equal(scanTool(home, 'claude', 'darwin').status, 'installed')
  assert.equal(scanTool(home, 'trae', 'darwin').status, 'installed')

  // Outdated status detection
  fs.writeFileSync(
    claudeSkillFile,
    `---\nname: geekgeekrun-cli\nmetadata:\n  version: 0.1.0\n---\n${MANAGED_MARKER}\nold`,
    'utf8'
  )
  assert.equal(scanTool(home, 'claude', 'darwin').status, 'outdated')

  // AppOutdated (newer version on disk) detection
  fs.writeFileSync(
    claudeSkillFile,
    `---\nname: geekgeekrun-cli\nmetadata:\n  version: 99.0.0\n---\n${MANAGED_MARKER}\nnewer`,
    'utf8'
  )
  assert.equal(scanTool(home, 'claude', 'darwin').status, 'appOutdated')

  // Third-party unmanaged file detection
  fs.writeFileSync(claudeSkillFile, '---\nname: geekgeekrun-cli\n---\n# Third-party skill', 'utf8')
  assert.equal(scanTool(home, 'claude', 'darwin').status, 'unknown')

  // Delete cleans up SKILL.md and removes geekgeekrun-cli from Trae skill-config.json while preserving other entries
  const deleteRes = await deleteSkills(['claude', 'trae'], { home, platform: 'darwin' })
  assert.equal(deleteRes.every((r) => r.status === 'success'), true)
  assert.equal(scanTool(home, 'claude', 'darwin').status, 'not-installed')
  assert.equal(scanTool(home, 'trae', 'darwin').status, 'not-installed')

  const traeConfigAfterDelete = JSON.parse(fs.readFileSync(traePaths.configPath, 'utf8'))
  assert.equal(traeConfigAfterDelete.managedSkills.other, 'user_upload')
  assert.equal('geekgeekrun-cli' in traeConfigAfterDelete.managedSkills, false)
})
