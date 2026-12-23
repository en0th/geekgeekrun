import { createHash } from 'node:crypto'

/**
 * 把一次自动开聊实际生效的筛选条件整理成可持久化的规范快照对象。
 * 只收录参与筛选/标记判定的字段，不含时间戳或运行 id，保证相同条件按 SHA-256 稳定去重。
 */

function sortStrings(values) {
  return Array.isArray(values) ? [...values].map(String).sort() : values
}

function sortNumbers(values) {
  return Array.isArray(values) ? [...values].map(Number).filter(Number.isFinite).sort((a, b) => a - b) : values
}

export function buildFilterConditionSnapshot(input = {}) {
  const llmPrompt =
    typeof input.jobFilterLlmPrompt === 'string' ? input.jobFilterLlmPrompt.trim() : ''
  const matchType = input.jobFilterMatchType === 'ai' ? 'ai' : 'regex'
  const useResume = input.jobFilterUseResume === true
  const resumeHash =
    typeof input.jobFilterResumeHash === 'string' ? input.jobFilterResumeHash : ''
  return {
    schemaVersion: 4,
    llmFilter: {
      matchType,
      enabled: matchType === 'ai' && llmPrompt.length > 0,
      prompt: llmPrompt,
      useResume,
      resumeHash
    },
    sources: (input.normalizedJobSource ?? []).map((it) => ({ ...it })),
    jobDetail: {
      nameRegExp: input.expectJobNameRegExpStr ?? '',
      typeRegExp: input.expectJobTypeRegExpStr ?? '',
      descRegExp: input.expectJobDescRegExpStr ?? '',
      legacyRegExp: input.expectJobRegExpStr ?? '',
      matchLogic: input.jobDetailRegExpMatchLogic ?? null,
      notMatchStrategy: input.jobNotMatchStrategy ?? null
    },
    city: {
      values: sortStrings(input.expectCityList ?? []),
      notMatchStrategy: input.expectCityNotMatchStrategy ?? null,
      scope: input.strategyScopeOptionWhenMarkJobCityNotMatch ?? null
    },
    salary: {
      allowedTypes: sortNumbers(input.expectSalaryTypeList ?? []),
      low: input.expectSalaryLow ?? null,
      high: input.expectSalaryHigh ?? null,
      calculateWay: input.expectSalaryCalculateWay ?? null,
      unit: input.expectSalaryUnit ?? null,
      enabled: !!input.isSalaryFilterEnabled,
      notMatchStrategy: input.expectSalaryNotMatchStrategy ?? null,
      scope: input.strategyScopeOptionWhenMarkSalaryNotMatch ?? null
    },
    workExp: {
      values: sortStrings(input.expectWorkExpList ?? []),
      notMatchStrategy: input.expectWorkExpNotMatchStrategy ?? null,
      scope: input.strategyScopeOptionWhenMarkJobWorkExpNotMatch ?? null
    },
    company: {
      allowList: sortStrings(input.targetCompanyList ?? []),
      allowListEnabled: !!input.enableCompanyAllowList,
      blockNameRegExp: input.blockCompanyNameRegExpStr ?? '',
      blockStrategy: input.blockCompanyNameRegMatchStrategy ?? null
    },
    active: {
      rangeIndex: input.markAsNotActiveSelectedTimeRange ?? null,
      rangeText: input.activeTimeRangeText ?? null,
      strategy: input.jobNotActiveStrategy ?? null
    },
    requiredConditions: input.requiredJobConditions ?? null,
    combine: {
      type: input.combineRecommendJobFilterType ?? null,
      any: input.anyCombineRecommendJobFilter ?? null,
      static: input.staticCombineRecommendJobFilterConditions ?? [],
      skipEmpty: !!input.isSkipEmptyConditionForCombineRecommendJobFilter
    }
  }
}

/**
 * 从运行时冻结的配置文件集合（boss.json + common-job-condition-config.json + target-company-list.json）
 * 构造规范筛选快照，供 SqlitePlugin 自动关联每条开聊/标记记录。
 */
export function buildFilterConditionSnapshotFromConfig(configMap = {}) {
  const boss = (configMap?.['boss.json'] ?? {})
  const common = (configMap?.['common-job-condition-config.json'] ?? {})
  const rawCompanies = configMap?.['target-company-list.json']
  const targetCompanyList = Array.isArray(rawCompanies)
    ? rawCompanies
        .map((item) => (typeof item === 'string' ? item : item?.name || item?.brandName || ''))
        .filter(Boolean)
    : []

  const expectCityList = Array.isArray(boss.expectCityList)
    ? boss.expectCityList
    : Array.isArray(common.expectCityList)
      ? common.expectCityList
      : []

  const expectWorkExpList = Array.isArray(boss.expectWorkExpList)
    ? boss.expectWorkExpList
    : Array.isArray(common.expectWorkExpList)
      ? common.expectWorkExpList
      : []

  return buildFilterConditionSnapshot({
    jobFilterMatchType: boss.jobFilterMatchType,
    jobFilterLlmPrompt: boss.jobFilterLlmPrompt,
    jobFilterUseResume: boss.jobFilterUseResume,
    jobFilterResumeHash: boss.jobFilterResumeHash,
    normalizedJobSource: Array.isArray(boss.jobSourceList) ? boss.jobSourceList : [],
    expectJobNameRegExpStr: boss.expectJobNameRegExpStr ?? common.expectJobNameRegExpStr ?? '',
    expectJobTypeRegExpStr: boss.expectJobTypeRegExpStr ?? common.expectJobTypeRegExpStr ?? '',
    expectJobDescRegExpStr: boss.expectJobDescRegExpStr ?? common.expectJobDescRegExpStr ?? '',
    expectJobRegExpStr: boss.expectJobRegExpStr ?? '',
    jobDetailRegExpMatchLogic: boss.jobDetailRegExpMatchLogic ?? common.jobDetailRegExpMatchLogic ?? null,
    jobNotMatchStrategy: boss.jobNotMatchStrategy ?? null,
    expectCityList,
    expectCityNotMatchStrategy: boss.expectCityNotMatchStrategy ?? null,
    strategyScopeOptionWhenMarkJobCityNotMatch: boss.strategyScopeOptionWhenMarkJobCityNotMatch ?? null,
    expectSalaryTypeList: boss.expectSalaryTypeList ?? [],
    expectSalaryLow: boss.expectSalaryLow ?? common.expectSalaryLow ?? null,
    expectSalaryHigh: boss.expectSalaryHigh ?? common.expectSalaryHigh ?? null,
    expectSalaryCalculateWay: boss.expectSalaryCalculateWay ?? common.expectSalaryCalculateWay ?? null,
    expectSalaryUnit: boss.expectSalaryUnit ?? common.expectSalaryUnit ?? null,
    isSalaryFilterEnabled: Boolean(
      boss.expectSalaryLow != null ||
      boss.expectSalaryHigh != null ||
      common.expectSalaryLow != null ||
      common.expectSalaryHigh != null
    ),
    expectSalaryNotMatchStrategy: boss.expectSalaryNotMatchStrategy ?? null,
    strategyScopeOptionWhenMarkSalaryNotMatch: boss.strategyScopeOptionWhenMarkSalaryNotMatch ?? null,
    expectWorkExpList,
    expectWorkExpNotMatchStrategy: boss.expectWorkExpNotMatchStrategy ?? null,
    strategyScopeOptionWhenMarkJobWorkExpNotMatch: boss.strategyScopeOptionWhenMarkJobWorkExpNotMatch ?? null,
    targetCompanyList,
    enableCompanyAllowList: targetCompanyList.length > 0,
    blockCompanyNameRegExpStr: boss.blockCompanyNameRegExpStr ?? common.blockCompanyNameRegExpStr ?? '',
    blockCompanyNameRegMatchStrategy: boss.blockCompanyNameRegMatchStrategy ?? null,
    markAsNotActiveSelectedTimeRange: boss.markAsNotActiveSelectedTimeRange ?? null,
    activeTimeRangeText: boss.activeTimeRangeText ?? null,
    jobNotActiveStrategy: boss.jobNotActiveStrategy ?? null,
    requiredJobConditions: boss.requiredJobConditions ?? common.requiredJobConditions ?? null,
    combineRecommendJobFilterType: boss.combineRecommendJobFilterType ?? null,
    anyCombineRecommendJobFilter: boss.anyCombineRecommendJobFilter ?? null,
    staticCombineRecommendJobFilterConditions: boss.staticCombineRecommendJobFilterConditions ?? [],
    isSkipEmptyConditionForCombineRecommendJobFilter: boss.isSkipEmptyConditionForCombineRecommendJobFilter ?? false
  })
}

export function serializeFilterConditionSnapshot(snapshot) {
  const content = typeof snapshot === 'string' ? snapshot : JSON.stringify(snapshot ?? {})
  const id = createHash('sha256').update(content, 'utf8').digest('hex')
  return { id, content }
}
