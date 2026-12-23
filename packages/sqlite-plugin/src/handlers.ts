import { DataSource, MoreThanOrEqual } from "typeorm";
import { createHash } from 'node:crypto';
import { BossActiveStatusRecord } from "./entity/BossActiveStatusRecord";
import { BossInfo } from "./entity/BossInfo";
import { CompanyInfo } from "./entity/CompanyInfo";
import { JobInfo } from "./entity/JobInfo";
import { parseCompanyScale, parseSalary, parseSalaryDetails } from "./utils/parser";
import { explicitJobNature } from '@geekgeekrun/utils/job-values.cjs'
import { maskApiSecret, getModelHashId } from '@geekgeekrun/utils/api-secret.cjs'
import { LlmModel } from './entity/LlmModel'
import { FilterConditionSnapshot } from './entity/FilterConditionSnapshot'
import { AiFilterVerificationCache } from './entity/AiFilterVerificationCache'
import { AiJobMatchRecord } from './entity/AiJobMatchRecord'
import { saveCapturedJob } from './job-discovery'
import { ChatStartupLog } from "./entity/ChatStartupLog";
import { BossInfoChangeLog } from "./entity/BossInfoChangeLog";
import { CompanyInfoChangeLog } from "./entity/CompanyInfoChangeLog";
import { JobInfoChangeLog } from "./entity/JobInfoChangeLog";
import { MarkAsNotSuitLog } from "./entity/MarkAsNotSuitLog";
import { ChatMessageRecord } from "./entity/ChatMessageRecord";
import { LlmModelUsageRecord } from "./entity/LlmModelUsageRecord";
import { JobHireStatusRecord } from "./entity/JobHireStatusRecord";
import { JobHireStatusLog } from "./entity/JobHireStatusLog";

function getBossInfoIfIsEqual (savedOne, currentOne) {
  if (savedOne === currentOne) {
    return true
  }
  if ((savedOne !== null && currentOne === null) ||
    (savedOne === null && currentOne !== null)) {
    return false;
  }
  if (
    ['__ggr_encryptBrandId', 'brandName', 'title', 'name'].some(key => savedOne[key] !== currentOne[key])
  ) {
    return false
  }
  return true
}

function getCompanyInfoIfIsEqual (savedOne, currentOne) {
  if (savedOne === currentOne) {
    return true
  }
  if (
    (savedOne !== null && currentOne === null) ||
    (savedOne === null && currentOne !== null)
  ) {
    return false;
  }
  if (['brandName', 'stage', 'scale', 'industry', 'introduce'].some(key => savedOne[key] !== currentOne[key])) {
    return false;
  }
  if (
    [...currentOne.labels ?? []].sort().join('-') !==
    [...savedOne.labels ?? []].sort().join('-')
  ) {
    return false
  }
  return true;
}

function cleanMultiLineTextForCompare (input: string) {
  return input
    // 去掉连续空行
    .replace(/\n\s*\n+/g, '\n')
    // 去掉连续的空白字符
    .replace(/\s+/g, ' ')
    // 去掉每行开头、结尾的空白字符
    .replace(/^\s+|\s+$/gm, '');
}
function getJobInfoIfIsEqual (savedOne, currentOne) {
  if (savedOne === currentOne) {
    return true
  }
  if (
    (savedOne !== null && currentOne === null) ||
    (savedOne === null && currentOne !== null)
  ) {
    return false;
  }
  if ([
    'encryptUserId',
    'invalidStatus',
    'jobName',
    'positionName',
    'locationName',
    'experienceName',
    'degreeName',
    'salaryDesc',
    'jobType',
    'jobTypeName',
    'jobNature',
    'jobNatureName',
    'payTypeDesc',
    'address',
    'jobStatusDesc'
  ].some(key => savedOne[key] !== currentOne[key])) {
    return false;
  }
  if (
    cleanMultiLineTextForCompare(savedOne.postDescription?.trim() ?? '') !== 
    cleanMultiLineTextForCompare(currentOne.postDescription?.trim() ?? '')
  ) {
    return false
  }
  if (
    [...currentOne.showSkills ?? []].sort().join('-') !==
    [...savedOne.showSkills ?? []].sort().join('-')
  ) {
    return false
  }
  return true;
}

export async function saveJobInfoFromRecommendPage(ds: DataSource, _jobInfo, runRecordId?: number) {
  const { bossInfo, brandComInfo, jobInfo } = _jobInfo;

  bossInfo['__ggr_encryptBrandId'] = brandComInfo.encryptBrandId
  bossInfo['__ggr_encryptBossId'] = jobInfo.encryptUserId
  //#region boss
  // get origin
  const bossInfoChangeLogRepository = ds.getRepository(BossInfoChangeLog)
  let lastSavedBossInfo
  try {
    lastSavedBossInfo = JSON.parse((await bossInfoChangeLogRepository.findOne({
      where: { encryptBossId: jobInfo.encryptUserId },
      order: { updateTime: "DESC" },
    })).dataAsJson);
  } catch {
    lastSavedBossInfo = null
  }
  const isBossInfoEqual = getBossInfoIfIsEqual(lastSavedBossInfo, bossInfo)
  if (!isBossInfoEqual) {
    const changeLog = new BossInfoChangeLog()
    changeLog.dataAsJson = JSON.stringify(bossInfo)
    changeLog.encryptBossId = jobInfo.encryptUserId
    changeLog.updateTime = new Date()
    await bossInfoChangeLogRepository.save(changeLog)
  }
  const boss = new BossInfo();
  boss.encryptBossId = jobInfo.encryptUserId;
  boss.encryptCompanyId = brandComInfo.encryptBrandId;
  boss.name = bossInfo.name;
  boss.title = bossInfo.title;
  boss.date = new Date();
  const bossInfoRepository = ds.getRepository(BossInfo);
  await bossInfoRepository.save(boss);
  //#endregion

  //#region company
  // get origin
  const companyInfoChangeLogRepository = ds.getRepository(CompanyInfoChangeLog)
  let lastSavedCompanyInfo
  try {
    lastSavedCompanyInfo = JSON.parse((await companyInfoChangeLogRepository.findOne({
      where: { encryptCompanyId: brandComInfo.encryptBrandId },
      order: { updateTime: "DESC" },
    })).dataAsJson);
  } catch {
    lastSavedCompanyInfo = null
  }
  const isCompanyInfoEqual = getCompanyInfoIfIsEqual(lastSavedCompanyInfo, brandComInfo)
  if (!isCompanyInfoEqual) {
    const changeLog = new CompanyInfoChangeLog()
    changeLog.dataAsJson = JSON.stringify(brandComInfo)
    changeLog.encryptCompanyId = brandComInfo.encryptBrandId
    changeLog.updateTime = new Date()
    await companyInfoChangeLogRepository.save(changeLog)
  }

  const company = new CompanyInfo();
  company.encryptCompanyId = brandComInfo.encryptBrandId;
  company.brandName = brandComInfo.brandName;
  company.name = brandComInfo.customerBrandName;
  company.industryName = brandComInfo.industryName;
  company.stageName = brandComInfo.stageName;
  const companyScale = parseCompanyScale(brandComInfo.scaleName);
  company.scaleLow = companyScale[0];
  company.scaleHigh = companyScale[1];

  const companyInfoRepository = ds.getRepository(CompanyInfo);
  await companyInfoRepository.save(company);
  //#endregion

  //#region job
  const jobInfoChangeLogRepository = ds.getRepository(JobInfoChangeLog);
  let lastSavedJobInfo
  try {
    lastSavedJobInfo = JSON.parse((await jobInfoChangeLogRepository.findOne({
      where: { encryptJobId: jobInfo.encryptId },
      order: { updateTime: "DESC" },
    })).dataAsJson);
  } catch {
    lastSavedJobInfo = null
  }
  const isJobInfoEqual = getJobInfoIfIsEqual(lastSavedJobInfo, jobInfo)
  if (!isJobInfoEqual) {
    const changeLog = new JobInfoChangeLog()
    changeLog.dataAsJson = JSON.stringify(jobInfo)
    changeLog.encryptJobId = jobInfo.encryptId
    changeLog.updateTime = new Date()
    await jobInfoChangeLogRepository.save(changeLog)
  }

  const job = new JobInfo();
  const jobSalary = parseSalary(jobInfo.salaryDesc);
  const salary = parseSalaryDetails(jobInfo.salaryDesc)
  const jobUpdatePayload: JobInfo = {
    address: jobInfo.address,
    degreeName: jobInfo.degreeName,
    description: jobInfo.postDescription,
    encryptBossId: jobInfo.encryptUserId,
    encryptCompanyId: brandComInfo.encryptBrandId,
    encryptJobId: jobInfo.encryptId,
    jobName: jobInfo.jobName,
    positionName: jobInfo.positionName,
    experienceName: jobInfo.experienceName,
    salaryHigh: jobSalary.high,
    salaryLow: jobSalary.low,
    salaryMonth: jobSalary.month,
    salaryDesc: salary.raw,
    salaryUnit: salary.unit,
    salaryAmountLow: salary.low,
    salaryAmountHigh: salary.high,
    jobNatureName: explicitJobNature(jobInfo),
  };

  Object.assign(job, jobUpdatePayload);

  saveCapturedJob((ds.driver as any).databaseConnection, job, runRecordId)
  //#endregion

  //#region save boss active status
  // look up if the lastActiveStatus of the newest one is equal to the current one.
  // if equal, just update the updateDate
  // else insert a new record

  const bossActiveStatusRecord = new BossActiveStatusRecord();
  bossActiveStatusRecord.encryptBossId = boss.encryptBossId;
  bossActiveStatusRecord.updateTime = new Date();
  bossActiveStatusRecord.lastActiveStatus = bossInfo.activeTimeDesc;

  const bossActiveStatusRecordRepository = ds.getRepository(
    BossActiveStatusRecord
  );
  const existNewestRecordByBossId =
    await bossActiveStatusRecordRepository.findOne({
      where: { encryptBossId: boss.encryptBossId },
      order: { updateTime: "DESC" },
    });
  if (
    existNewestRecordByBossId &&
    existNewestRecordByBossId.lastActiveStatus === bossInfo.activeTimeDesc
  ) {
    bossActiveStatusRecord.id = existNewestRecordByBossId.id;
  }
  await bossActiveStatusRecordRepository.save(bossActiveStatusRecord);
  //#endregion
  return;
}

export async function ensureFilterConditionSnapshot(
  ds: DataSource,
  snapshot: unknown
): Promise<string | undefined> {
  if (snapshot === null || snapshot === undefined) return undefined
  const content = typeof snapshot === 'string' ? snapshot : JSON.stringify(snapshot)
  if (!content) return undefined
  const id = createHash('sha256').update(content, 'utf8').digest('hex')
  await ds
    .createQueryBuilder()
    .insert()
    .into(FilterConditionSnapshot)
    .values({ id, content, createdAt: new Date() })
    .orIgnore()
    .execute()
  return id
}

export async function getAiFilterCacheEntries(
  ds: DataSource,
  keys: string[]
): Promise<Map<string, Record<string, unknown>>> {
  const validKeys = [...new Set((keys ?? []).filter((k) => typeof k === 'string' && k))]
  const result = new Map<string, Record<string, unknown>>()
  if (!validKeys.length) return result
  const repo = ds.getRepository(AiFilterVerificationCache)
  const rows = await repo
    .createQueryBuilder('c')
    .where('c.cacheKey IN (:...keys)', { keys: validKeys })
    .getMany()
  if (!rows.length) return result
  const nowIso = new Date().toISOString()
  const placeholders = rows.map(() => '?').join(', ')
  await ds.query(
    `UPDATE "ai_filter_verification_cache" SET "lastAccessedAt" = ? WHERE "cacheKey" IN (${placeholders})`,
    [nowIso, ...rows.map((r) => r.cacheKey)]
  )
  for (const row of rows) {
    try {
      const parsed = JSON.parse(row.decisionJson)
      if (parsed && typeof parsed === 'object') result.set(row.cacheKey, parsed)
    } catch {
      // ignore malformed cache entry
    }
  }
  return result
}

export async function upsertAiFilterCacheEntries(
  ds: DataSource,
  entries: Array<{
    cacheKey: string
    stage: string
    promptHash: string
    model: string
    encryptJobId?: string
    jobHash?: string
    decision: Record<string, unknown>
  }>,
  { maxEntries = 5000 }: { maxEntries?: number } = {}
): Promise<void> {
  const valid = (entries ?? []).filter((e) => e?.cacheKey && e?.stage)
  if (!valid.length) return
  const now = new Date()
  for (const entry of valid) {
    const decisionJson = JSON.stringify(entry.decision ?? {})
    await ds.query(
      `INSERT INTO "ai_filter_verification_cache" ` +
        `("cacheKey", "stage", "promptHash", "model", "encryptJobId", "jobHash", "decisionJson", "createdAt", "lastAccessedAt") ` +
        `VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?) ` +
        `ON CONFLICT("cacheKey") DO UPDATE SET ` +
        `"decisionJson" = excluded."decisionJson", "lastAccessedAt" = excluded."lastAccessedAt"`,
      [
        entry.cacheKey,
        entry.stage,
        entry.promptHash ?? '',
        entry.model ?? '',
        entry.encryptJobId ?? '',
        entry.jobHash ?? '',
        decisionJson,
        now.toISOString(),
        now.toISOString()
      ]
    )
  }
  if (Number.isInteger(maxEntries) && maxEntries > 0) {
    await ds.query(
      `DELETE FROM "ai_filter_verification_cache" WHERE "cacheKey" IN (` +
        `SELECT "cacheKey" FROM "ai_filter_verification_cache" ` +
        `ORDER BY "lastAccessedAt" DESC, "createdAt" DESC LIMIT -1 OFFSET ?` +
        `)`,
      [maxEntries]
    )
  }
}

export async function saveAiJobMatchRecord(
  ds: DataSource,
  payload: {
    encryptJobId: string
    runRecordId?: number | null
    stage: string
    status: string
    matchScore?: number
    explain?: string
    reason?: string
    thinkingContent?: string | null
    model?: string | null
  }
): Promise<void> {
  if (!payload?.encryptJobId) return
  const repo = ds.getRepository(AiJobMatchRecord)
  const record = new AiJobMatchRecord()
  record.encryptJobId = payload.encryptJobId
  record.runRecordId = payload.runRecordId ?? null
  record.stage = payload.stage || 'detail'
  record.status = payload.status || 'unknown'
  record.matchScore = Number.isFinite(Number(payload.matchScore)) ? Math.round(Number(payload.matchScore)) : -1
  record.explain = typeof payload.explain === 'string' ? payload.explain : ''
  record.reason = typeof payload.reason === 'string' ? payload.reason : ''
  record.thinkingContent = typeof payload.thinkingContent === 'string' ? payload.thinkingContent : null
  record.model = typeof payload.model === 'string' ? payload.model : null
  record.createdAt = new Date()
  await repo.save(record)
}

export async function saveChatStartupRecord(
  ds: DataSource,
  _jobInfo,
  { encryptUserId },
  {
    autoStartupChatRecordId = undefined,
    chatStartupFrom = undefined,
    jobSource = undefined,
    filterConditionSnapshotId = undefined,
    filterConditionSnapshot = undefined
  }: {
    autoStartupChatRecordId?: number
    chatStartupFrom?: ChatStartupLog['chatStartupFrom']
    jobSource?: ChatStartupLog['jobSource']
    filterConditionSnapshotId?: string
    filterConditionSnapshot?: unknown
  } = {}
) {
  const { jobInfo } = _jobInfo;
  const resolvedSnapshotId =
    filterConditionSnapshotId ??
    (filterConditionSnapshot ? await ensureFilterConditionSnapshot(ds, filterConditionSnapshot) : undefined)

  //#region chat-startup-log
  const chatStartupLog = new ChatStartupLog()
  const chatStartupLogPayload: Partial<ChatStartupLog> = {
    date: new Date(),
    encryptCurrentUserId: encryptUserId,
    encryptJobId: jobInfo.encryptId,
    autoStartupChatRecordId,
    chatStartupFrom,
    jobSource,
    filterConditionSnapshotId: resolvedSnapshotId
  }
  Object.assign(chatStartupLog, chatStartupLogPayload)

  const chatStartupLogRepository = ds.getRepository(ChatStartupLog);
  await chatStartupLogRepository.save(chatStartupLog);
  //#endregion
  return
}

export async function saveMarkAsNotSuitRecord(
  ds: DataSource,
  _jobInfo,
  { encryptUserId },
  {
    autoStartupChatRecordId = undefined,
    markFrom = undefined,
    extInfo = undefined,
    markReason = undefined,
    markOp = undefined,
    jobSource = undefined,
    notSuitReasons = undefined,
    filterConditionSnapshotId = undefined,
    filterConditionSnapshot = undefined
  }: {
    autoStartupChatRecordId?: number
    markFrom?: MarkAsNotSuitLog['markFrom']
    extInfo?: unknown
    markReason?: MarkAsNotSuitLog['markReason']
    markOp?: MarkAsNotSuitLog['markOp']
    jobSource?: MarkAsNotSuitLog['jobSource']
    notSuitReasons?: unknown
    filterConditionSnapshotId?: string
    filterConditionSnapshot?: unknown
  } = {}
) {
  const { jobInfo } = _jobInfo;
  const resolvedSnapshotId =
    filterConditionSnapshotId ??
    (filterConditionSnapshot ? await ensureFilterConditionSnapshot(ds, filterConditionSnapshot) : undefined)

  //#region mark-as-not-suit-log
  const markAsNotSuitLog = new MarkAsNotSuitLog()
  const markAsNotSuitLogPayload: Partial<MarkAsNotSuitLog> = {
    date: new Date(),
    encryptCurrentUserId: encryptUserId,
    encryptJobId: jobInfo.encryptId,
    autoStartupChatRecordId,
    markFrom,
    markReason,
    extInfo: extInfo ? JSON.stringify(extInfo) : undefined,
    markOp,
    jobSource,
    notSuitReasons: Array.isArray(notSuitReasons)
      ? JSON.stringify(notSuitReasons)
      : typeof notSuitReasons === 'string'
        ? notSuitReasons
        : undefined,
    filterConditionSnapshotId: resolvedSnapshotId
  }
  Object.assign(markAsNotSuitLog, markAsNotSuitLogPayload)

  const markAsNotSuitLogRepository = ds.getRepository(MarkAsNotSuitLog);
  await markAsNotSuitLogRepository.save(markAsNotSuitLog);
  //#endregion
  return
}

export async function saveChatMessageRecord(
  ds: DataSource,
  records: ChatMessageRecord[]
) {
  //#region mark-as-not-suit-log
  const chatMessageRecordList = records.map(it => {
    const o = new ChatMessageRecord()
    Object.assign(o, it)
    return o
  })
  const chatMessageRecordRepository = ds.getRepository(ChatMessageRecord);
  await chatMessageRecordRepository.save(chatMessageRecordList);
  //#endregion
  return
}

export async function saveGptCompletionRequestRecord(
  ds: DataSource,
  records: LlmModelUsageRecord[]
) {
  const modelRepo = ds.getRepository(LlmModel)
  const list = [] as LlmModelUsageRecord[]
  const seenModels = new Map<string, LlmModel>()

  for (const it of records) {
    const o = new LlmModelUsageRecord()
    for (const k of Object.keys(it)) {
      o[k] = it[k]
    }
    const rawSecret = typeof it.providerApiSecret === 'string' ? it.providerApiSecret : null
    const modelHashId = it.modelHashId || getModelHashId(it.providerCompleteApiUrl, rawSecret, it.model)
    const maskedSecret = rawSecret == null ? null : maskApiSecret(rawSecret)
    o.modelHashId = modelHashId
    o.providerApiSecret = maskedSecret as string
    list.push(o)

    if (!seenModels.has(modelHashId)) {
      const m = new LlmModel()
      m.modelHashId = modelHashId
      m.providerCompleteApiUrl = it.providerCompleteApiUrl ?? ''
      m.model = it.model ?? ''
      m.providerApiSecret = maskedSecret
      m.friendlyName = null
      seenModels.set(modelHashId, m)
    }
  }

  if (seenModels.size) {
    await modelRepo
      .createQueryBuilder()
      .insert()
      .into(LlmModel)
      .values([...seenModels.values()])
      .orIgnore()
      .execute()
  }
  const usageRepo = ds.getRepository(LlmModelUsageRecord)
  await usageRepo.save(list)
  return
}

function historyDateCondition(days: number) {
  const cutoff = new Date(Date.now() - days * 24 * 60 * 60 * 1000)
  // Preserve the existing UTC calendar-day boundary without applying DATE() to every row.
  cutoff.setUTCHours(0, 0, 0, 0)
  return MoreThanOrEqual(cutoff)
}

export async function getNotSuitMarkRecordsInLastSomeDays (ds: DataSource, days = 0, encryptCurrentUserId?: string) {
  if (typeof encryptCurrentUserId !== 'string' || !encryptCurrentUserId.trim()) return []
  const repo = ds.getRepository(MarkAsNotSuitLog)
  const result = await repo.findBy({
    encryptCurrentUserId,
    date: historyDateCondition(days)
  })
  return result
}

export async function getChatStartupRecordsInLastSomeDays (ds: DataSource, days = 0, encryptCurrentUserId?: string) {
  if (typeof encryptCurrentUserId !== 'string' || !encryptCurrentUserId.trim()) return []
  const repo = ds.getRepository(ChatStartupLog)
  const result = await repo.findBy({
    encryptCurrentUserId,
    date: historyDateCondition(days)
  })
  return result
}

export async function getBossIdsByJobIds (ds: DataSource, jobIds: string[] = []) {
  const repo = ds.getRepository(JobInfo)
  const result = await repo.find({
    where: jobIds.map(
      id => ({
        encryptJobId: id
      })
    )
  })
  return result
}

export async function saveJobHireStatusRecord(
  ds: DataSource,
  record: JobHireStatusRecord
) {
  const jobHireStatusRecordRepository = ds.getRepository(JobHireStatusRecord);
  const previous = await jobHireStatusRecordRepository.findOne({
    where: { encryptJobId: record.encryptJobId }
  });
  await jobHireStatusRecordRepository.save(record);
  // keep a history of changes, so it's known when a job was closed
  if (!previous || previous.hireStatus !== record.hireStatus) {
    const log = new JobHireStatusLog();
    log.encryptJobId = record.encryptJobId;
    log.hireStatus = record.hireStatus;
    log.checkedAt = record.lastSeenDate;
    await ds.getRepository(JobHireStatusLog).save(log);
  }
  return
}

export async function getJobHireStatusRecord(
  ds: DataSource,
  encryptJobId: string
) {
  const repo = ds.getRepository(JobHireStatusRecord)
  const result = await repo.findOne({
    where: {
      encryptJobId
    }
  })
  return result
}
