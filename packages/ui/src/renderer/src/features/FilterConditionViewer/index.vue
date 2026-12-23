<template>
  <div class="filter-condition-viewer">
    <template v-if="parsed">
      <section v-for="section in sections" :key="section.title" class="section">
        <h4>{{ section.title }}</h4>
        <dl>
          <template v-for="item in section.items" :key="item.label">
            <dt>{{ item.label }}</dt>
            <dd>{{ item.value }}</dd>
          </template>
        </dl>
      </section>

      <details class="raw">
        <summary>查看原始 JSON</summary>
        <pre>{{ prettyJson }}</pre>
      </details>
    </template>
    <pre v-else-if="content" class="raw-fallback">{{ content }}</pre>
    <div v-else class="empty-hint">该条记录未保存当时的筛选条件快照。</div>
  </div>
</template>

<script setup lang="ts">
import { computed } from 'vue'

const props = defineProps<{ content?: string | null }>()

const parsed = computed<Record<string, any> | null>(() => {
  if (!props.content || typeof props.content !== 'string') return null
  try {
    const value = JSON.parse(props.content)
    return value && typeof value === 'object' ? value : null
  } catch {
    return null
  }
})

const prettyJson = computed(() => (parsed.value ? JSON.stringify(parsed.value, null, 2) : ''))

function strategyText(value: unknown): string {
  switch (value) {
    case 1:
      return '在 BOSS 标记不合适'
    case 2:
      return '仅记录到本地'
    case 3:
      return '不操作'
    default:
      return value === null || value === undefined ? '未设置' : `策略(${String(value)})`
  }
}

function scopeText(value: unknown): string {
  switch (value) {
    case 1:
      return '全部职位'
    case 2:
      return '仅公司匹配的职位'
    default:
      return value === null || value === undefined ? '未设置' : `范围(${String(value)})`
  }
}

function matchLogicText(value: unknown): string {
  switch (value) {
    case 1:
      return '全部满足（AND）'
    case 2:
      return '任一满足（OR）'
    default:
      return '未设置'
  }
}

function salaryRangeText(low: unknown, high: unknown, unit: string): string {
  const hasLow = low !== null && low !== undefined && low !== ''
  const hasHigh = high !== null && high !== undefined && high !== ''
  if (!hasLow && !hasHigh) return '不限'
  if (hasLow && hasHigh) return `${low} - ${high} ${unit}`.trim()
  if (hasLow) return `${low} ${unit}以上`.trim()
  return `${high} ${unit}以下`.trim()
}

function listText(value: unknown): string {
  return Array.isArray(value) && value.length ? value.join('、') : '不限'
}

function regexText(value: unknown): string {
  return typeof value === 'string' && value.trim() ? value : '不限'
}

/** 兼容结构化 schemaVersion>=4 快照与既有 run_record.configSnapshot */
const sections = computed(() => {
  const data = parsed.value
  if (!data) return []

  if (typeof data.schemaVersion === 'number' && data.schemaVersion >= 4) {
    const sources = Array.isArray(data.sources)
      ? data.sources
          .map((it: any) => {
            if (typeof it === 'string') return it
            const label = it?.keyword || it?.companyName || it?.brandName || it?.label || ''
            return label ? `${it.type || 'source'}: ${label}` : it?.type
          })
          .filter(Boolean)
          .join('、')
      : ''

    const unitLabel =
      data.salary?.unit ||
      (data.salary?.calculateWay === 2 ? '万年包' : 'K/月')

    const req = data.requiredConditions
    const reqItems = req && typeof req === 'object'
      ? [
          ...(Array.isArray(req.excludedWords) && req.excludedWords.length
            ? [{ label: '岗位/JD 屏蔽词', value: req.excludedWords.join('、') }]
            : []),
          ...(Array.isArray(req.jobNatures) && req.jobNatures.length
            ? [{ label: '求职类型', value: req.jobNatures.join('、') }]
            : []),
          ...(Array.isArray(req.degrees) && req.degrees.length
            ? [{ label: '学历要求', value: req.degrees.join('、') }]
            : [])
        ]
      : []

    return [
      ...(data.llmFilter?.enabled
        ? [
            {
              title: 'AI 筛选',
              items: [
                { label: '匹配方式', value: 'AI 匹配' },
                { label: 'Prompt', value: data.llmFilter?.prompt || '' }
              ]
            }
          ]
        : []),
      {
        title: '数据来源',
        items: [{ label: '职位来源', value: sources || '默认推荐' }]
      },
      {
        title: '职位与关键词',
        items: [
          { label: '职位名称规则', value: regexText(data.jobDetail?.nameRegExp) },
          { label: '职位分类规则', value: regexText(data.jobDetail?.typeRegExp) },
          { label: '岗位描述规则', value: regexText(data.jobDetail?.descRegExp) },
          ...(data.jobDetail?.legacyRegExp
            ? [{ label: '旧版统一规则', value: regexText(data.jobDetail.legacyRegExp) }]
            : []),
          { label: '匹配逻辑', value: matchLogicText(data.jobDetail?.matchLogic) },
          { label: '不匹配处理', value: strategyText(data.jobDetail?.notMatchStrategy) }
        ]
      },
      {
        title: '城市、薪资与经验',
        items: [
          { label: '期望城市', value: listText(data.city?.values) },
          {
            label: '薪资范围',
            value: data.salary?.enabled
              ? salaryRangeText(data.salary?.low, data.salary?.high, unitLabel)
              : '未限制'
          },
          { label: '工作经验', value: listText(data.workExp?.values) },
          { label: '薪资不匹配处理', value: strategyText(data.salary?.notMatchStrategy) },
          { label: '作用范围', value: scopeText(data.salary?.scope) }
        ]
      },
      {
        title: '公司与活跃度',
        items: [
          { label: '公司白名单', value: listText(data.company?.allowList) },
          { label: '公司排除规则', value: regexText(data.company?.blockNameRegExp) },
          {
            label: '活跃度门槛',
            value:
              data.active?.rangeText ||
              (data.active?.rangeIndex ? `档位 #${data.active.rangeIndex}` : '不限')
          },
          ...reqItems
        ]
      }
    ]
  }

  // Fallback: existing auto_start_chat_run_record.configSnapshot
  const boss = data.boss ?? data['boss.json'] ?? data
  const companies = data.companies ?? data['target-company-list.json'] ?? []
  return [
    {
      title: '运行配置快照',
      items: [
        { label: '运行模式', value: boss.runMode === 'collect' ? '只收集岗位数据' : '自动打招呼' },
        { label: '期望城市', value: listText(boss.expectCityList) },
        {
          label: '期望薪资',
          value: salaryRangeText(boss.expectSalaryLow, boss.expectSalaryHigh, boss.expectSalaryUnit || 'K')
        },
        { label: '工作经验', value: listText(boss.expectWorkExpList) },
        { label: '职位名称规则', value: regexText(boss.expectJobNameRegExpStr) },
        { label: '职位分类规则', value: regexText(boss.expectJobTypeRegExpStr) },
        { label: '职位描述规则', value: regexText(boss.expectJobDescRegExpStr) },
        { label: '公司白名单', value: listText(Array.isArray(companies) ? companies.map((c: any) => typeof c === 'string' ? c : c?.name).filter(Boolean) : []) }
      ]
    }
  ]
})
</script>

<style scoped lang="scss">
.filter-condition-viewer {
  font-size: 13px;

  .section {
    margin-bottom: 16px;

    h4 {
      margin: 0 0 8px;
      padding-left: 8px;
      border-left: 3px solid var(--el-color-primary);
      font-size: 13px;
      line-height: 1.4;
    }

    dl {
      display: grid;
      grid-template-columns: 120px 1fr;
      gap: 6px 12px;
      margin: 0;

      dt {
        color: var(--el-text-color-secondary);
      }

      dd {
        margin: 0;
        word-break: break-word;
      }
    }
  }

  .raw {
    margin-top: 8px;

    summary {
      cursor: pointer;
      color: var(--el-color-primary);
    }

    pre {
      max-height: 320px;
      overflow: auto;
      padding: 8px;
      background: var(--el-fill-color-light);
      border-radius: 4px;
      font-size: 12px;
    }
  }

  .raw-fallback {
    max-height: 320px;
    overflow: auto;
    padding: 8px;
    background: var(--el-fill-color-light);
    border-radius: 4px;
  }

  .empty-hint {
    color: var(--el-text-color-secondary);
    padding: 16px 0;
  }
}
</style>
