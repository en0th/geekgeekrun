import { saveGptCompletionRequestRecord } from '@geekgeekrun/sqlite-plugin/dist/handlers'

export enum RequestSceneEnum {
  testing = 1,
  readNoReplyAutoReminder = 2,
  geekAutoStartWithBoss = 3,
  resumeImport = 4,
  resumeEditing = 5
}

let dbInitPromise
export const recordGptCompletionRequest = async (payload) => {
  const { getPublicDbFilePath } = await import(
    '@geekgeekrun/geek-auto-start-chat-with-boss/runtime-file-utils.mjs'
  )
  const { initDb } = await import('@geekgeekrun/sqlite-plugin')

  if (!dbInitPromise) {
    dbInitPromise = initDb(getPublicDbFilePath())
  }
  const ds = await dbInitPromise
  const o = { ...payload }
  await saveGptCompletionRequestRecord(ds, [o])
}
