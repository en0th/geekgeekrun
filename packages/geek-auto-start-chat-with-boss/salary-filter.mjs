import { parseSalaryDetails, matchesSalaryDetails } from '@geekgeekrun/utils/job-values.cjs'

/**
 * 多薪资周期并行筛选与实时元换算（底层严格走权威 job-values.cjs，保留面议与 PUA 保护）。
 *
 * unit 编码与现有 job-values.cjs 保持一致：
 *   1 = 月薪 K/月（或 Ux 表单中的 month 元/月 -> 换算为 K）
 *   2 = 年包 万元/年
 *   3 = 日薪 元/天
 *   4 = 时薪 元/小时
 */
export const SALARY_UNIT_TO_CODE = Object.freeze({
  month: 1,
  year: 2,
  day: 3,
  hour: 4
})

export const SALARY_PERIOD_OPTIONS = Object.freeze([
  { key: 'month', code: 1, label: '月薪（K/月）', unitText: 'K/月' },
  { key: 'year', code: 2, label: '年包（万/年）', unitText: '万/年' },
  { key: 'day', code: 3, label: '日薪（元/天）', unitText: '元/天' },
  { key: 'hour', code: 4, label: '时薪（元/小时）', unitText: '元/小时' }
])

function toPositiveBound(val) {
  if (val === null || val === undefined || val === '') return null
  const num = Number(val)
  return Number.isFinite(num) && num > 0 ? num : null
}

/**
 * 归一化并行薪资周期列表：
 * `[{ unit: 'day' | 'hour' | 'month' | 'year' | 1 | 2 | 3 | 4, enabled?: boolean, low?: number|null, high?: number|null }]`
 */
export function normalizeExtraSalaryPeriods(raw) {
  if (!Array.isArray(raw)) return []
  const seen = new Set()
  const out = []
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue
    const code =
      typeof item.unit === 'number'
        ? item.unit
        : SALARY_UNIT_TO_CODE[String(item.unit ?? '').trim()]
    if (![1, 2, 3, 4].includes(code) || seen.has(code)) continue
    seen.add(code)
    let low = toPositiveBound(item.low)
    let high = toPositiveBound(item.high)
    if (low !== null && high !== null && low > high) {
      ;[low, high] = [high, low]
    }
    const key = Object.keys(SALARY_UNIT_TO_CODE).find((k) => SALARY_UNIT_TO_CODE[k] === code)
    out.push({
      unit: key,
      code,
      enabled: item.enabled !== false,
      low,
      high
    })
  }
  return out
}

/**
 * 判断岗位薪资是否满足主薪资条件或任意已启用的并行薪资周期条件。
 * 保留 PUA 密文失败闭合与面议判断：任何 PUA 密文薪资一律返回 false。
 */
export function matchesMultiPeriodSalary(salaryInput, primary = {}, extraPeriods = []) {
  const parsed =
    typeof salaryInput === 'string'
      ? parseSalaryDetails(salaryInput)
      : salaryInput && typeof salaryInput === 'object'
        ? salaryInput
        : parseSalaryDetails('')

  if (parsed.status === 'obfuscated') return false

  const activeExtra = normalizeExtraSalaryPeriods(extraPeriods).filter((p) => p.enabled)
  const hasPrimary = primary?.low != null || primary?.high != null

  if (!hasPrimary && !activeExtra.length) return true

  if (hasPrimary && matchesSalaryDetails(parsed, {
    low: primary.low ?? null,
    high: primary.high ?? null,
    unit: typeof primary.unit === 'string' ? SALARY_UNIT_TO_CODE[primary.unit] ?? 1 : (primary.unit ?? 1)
  })) {
    return true
  }

  for (const period of activeExtra) {
    if (period.low == null && period.high == null) {
      // 该周期启用且不设数值上下限时，只要岗位计薪单位匹配即放行
      const expected = { 1: 'month', 2: 'year', 3: 'day', 4: 'hour' }[period.code]
      if (parsed.status === 'parsed' && parsed.unit === expected) return true
      continue
    }
    if (
      matchesSalaryDetails(parsed, {
        low: period.low,
        high: period.high,
        unit: period.code
      })
    ) {
      return true
    }
  }
  return false
}

const fmtYuan = (n) => Math.round(n).toLocaleString('zh-CN')

/**
 * 根据 Ux 表单输入的单位与上下限生成实时元换算提示文本。
 * Ux 表单中 month 单位输入框直接为「元/月」，year 为「万元/年」，day 为「元/天」，hour 为「元/小时」。
 */
export function formatSalaryYuanHint(unit, low, high) {
  const lo = toPositiveBound(low)
  const hi = toPositiveBound(high)
  if (lo === null && hi === null) return ''
  const [min, max] = lo !== null && hi !== null && lo > hi ? [hi, lo] : [lo, hi]
  const rangeStr = (fn, suffix) => {
    if (min !== null && max !== null) return `${fn(min)} – ${fn(max)} ${suffix}`
    if (min !== null) return `≥ ${fn(min)} ${suffix}`
    return `≤ ${fn(max)} ${suffix}`
  }

  if (unit === 'month') {
    const kText = rangeStr((v) => (v / 1000).toFixed(v % 1000 === 0 ? 0 : 1), 'K/月')
    const annualText = rangeStr((v) => ((v * 12) / 10000).toFixed(1), '万/年（按12薪）')
    return `约 ${kText}，折合 ${annualText}`
  }
  if (unit === 'year') {
    const monthlyText = rangeStr((v) => fmtYuan((v * 10000) / 12), '元/月')
    return `按 12 薪折合 ${monthlyText}`
  }
  if (unit === 'day') {
    const monthlyRef = rangeStr((v) => fmtYuan(v * 21.75), '元/月')
    return `按 21.75 个工作日参考约 ${monthlyRef}（筛选时仍按日薪独立比较）`
  }
  if (unit === 'hour') {
    const monthlyRef = rangeStr((v) => fmtYuan(v * 174), '元/月')
    return `按 174 工时参考约 ${monthlyRef}（筛选时仍按时薪独立比较）`
  }
  return ''
}
