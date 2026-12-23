import { ipcMain } from 'electron'
import {
  deleteSkills,
  installSkills,
  isSkillToolId,
  scanSkills
} from '@geekgeekrun/utils/skill-installer/index.mjs'

function handleIdempotent(channel: string, fn: Parameters<typeof ipcMain.handle>[1]) {
  ipcMain.removeHandler(channel)
  ipcMain.handle(channel, fn)
}

export function registerSkillInstallerIpc(): void {
  handleIdempotent('skill-installer:scan', () => scanSkills())

  handleIdempotent(
    'skill-installer:install',
    async (
      _ev,
      payload: { toolIds?: unknown[]; forceToolIds?: unknown[]; allowDowngradeIds?: unknown[] } = {}
    ) => {
      const toolIds = (Array.isArray(payload.toolIds) ? payload.toolIds : []).filter(isSkillToolId)
      const forceToolIds = (Array.isArray(payload.forceToolIds) ? payload.forceToolIds : []).filter(
        isSkillToolId
      )
      const allowDowngradeIds = (
        Array.isArray(payload.allowDowngradeIds) ? payload.allowDowngradeIds : []
      ).filter(isSkillToolId)
      const results = await installSkills(toolIds, { forceToolIds, allowDowngradeIds })
      return { results, scan: scanSkills() }
    }
  )

  handleIdempotent('skill-installer:delete', async (_ev, payload: { toolIds?: unknown[] } = {}) => {
    const toolIds = (Array.isArray(payload.toolIds) ? payload.toolIds : []).filter(isSkillToolId)
    const results = await deleteSkills(toolIds)
    return { results, scan: scanSkills() }
  })
}
