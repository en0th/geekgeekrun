import { parseLlmJson } from './llm-json.mjs'
import { pickFilterExplanationConfig } from './filter-explainer.mjs'

/**
 * 自然语言 / 当前筛选条件 → 搜索关键词与结构化筛选建议生成器（纯函数）。
 * 所有模型输出均经严格确定性校验与去重，不会把模型臆造的非法值写入表单。
 */

export const MAX_GENERATED_KEYWORDS = 12

const VALID_EXPERIENCE_LABELS = new Set([
  '经验不限',
  '在校生',
  '应届生',
  '1年以内',
  '1-3年',
  '3-5年',
  '5-10年',
  '10年以上'
])

export const SEARCH_GENERATION_SYSTEM_PROMPT = [
  '你是求职搜索词与筛选条件规划助手。根据用户的求职意图或当前筛选条件，生成可直接用于 BOSS 直聘搜索的关键词和结构化筛选建议。',
  '只输出一个严格 JSON 对象，不要包含额外说明或 Markdown 以外的内容，结构如下：',
  '{"searchKeywords":["前端开发","TypeScript工程师"],"titles":["前端","Vue"],"cities":["上海","杭州"],"experience":["3-5年"],"excludedWords":["外包","驻场"],"salary":{"unit":"month","low":25000,"high":45000},"summary":"一句话概括这套搜索与筛选策略"}',
  '',
  '规则：',
  '1. searchKeywords：3-8 个具体、可在 BOSS 直接搜索的岗位关键词（如“前端开发”“Java后端”“AI产品经理”），不要写“高薪”“远程”等泛词。',
  '2. titles：用于匹配岗位名称的核心词数组；若用户未指明可与 searchKeywords 保持一致或留空数组。',
  '3. cities：标准中文城市名（不带“市”字，如“北京”“上海”“杭州”）；未提及则输出 []。',
  '4. experience：只能从 [经验不限, 在校生, 应届生, 1年以内, 1-3年, 3-5年, 5-10年, 10年以上] 中选取；未提及输出 []。',
  '5. excludedWords：岗位/JD 屏蔽词（如“外包”“驻场”）；未提及输出 []。',
  '6. salary：仅当用户明确提到薪资时填写，unit 只能是 month(元/月)、year(万元/年)、day(元/天)、hour(元/小时)，low/high 为数字或 null；未提及时设为 null。',
  '7. 不得编造用户未表达的限制。'
].join('\n')

export function buildSearchConditionGenerationMessages({ userIntent = '', currentForm = null } = {}) {
  const intent = typeof userIntent === 'string' ? userIntent.trim() : ''
  const context = currentForm ? pickFilterExplanationConfig(currentForm) : null
  const payload = {}
  if (intent) payload['用户求职描述'] = intent
  if (context && Object.keys(context).length) payload['当前已有筛选条件'] = context
  if (!Object.keys(payload).length) {
    throw new Error('SEARCH_GENERATION_INPUT_EMPTY')
  }
  return [
    { role: 'system', content: SEARCH_GENERATION_SYSTEM_PROMPT },
    { role: 'user', content: JSON.stringify(payload, null, 2) }
  ]
}

function normalizeUniqueStrings(list, maxCount = 20, transform = (s) => s) {
  if (!Array.isArray(list)) return []
  const seen = new Set()
  const out = []
  for (const raw of list) {
    if (typeof raw !== 'string') continue
    const val = transform(raw.trim())
    if (!val) continue
    const key = val.toLowerCase()
    if (seen.has(key)) continue
    seen.add(key)
    out.push(val)
    if (out.length >= maxCount) break
  }
  return out
}

function normalizeSalarySuggestion(raw) {
  if (!raw || typeof raw !== 'object') return null
  const unit = ['month', 'year', 'day', 'hour'].includes(raw.unit) ? raw.unit : null
  if (!unit) return null
  const lowNum = Number(raw.low)
  const highNum = Number(raw.high)
  let low = Number.isFinite(lowNum) && lowNum > 0 ? lowNum : null
  let high = Number.isFinite(highNum) && highNum > 0 ? highNum : null
  if (low === null && high === null) return null
  if (low !== null && high !== null && low > high) {
    ;[low, high] = [high, low]
  }
  return { unit, low, high }
}

export function parseAndNormalizeSearchGeneration(content) {
  if (typeof content !== 'string' || !content.trim()) {
    throw new Error('EMPTY_SEARCH_GENERATION_RESPONSE')
  }
  const parsed = parseLlmJson(content)
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error('INVALID_SEARCH_GENERATION_JSON')
  }
  const searchKeywords = normalizeUniqueStrings(parsed.searchKeywords, MAX_GENERATED_KEYWORDS)
  const titles = normalizeUniqueStrings(parsed.titles, 20)
  const cities = normalizeUniqueStrings(parsed.cities, 20, (c) =>
    c.length > 2 && c.endsWith('市') ? c.slice(0, -1) : c
  )
  const experience = normalizeUniqueStrings(parsed.experience, 10).filter((e) =>
    VALID_EXPERIENCE_LABELS.has(e)
  )
  const excludedWords = normalizeUniqueStrings(parsed.excludedWords, 20)
  const salary = normalizeSalarySuggestion(parsed.salary)
  const summary = typeof parsed.summary === 'string' ? parsed.summary.trim() : ''

  if (!searchKeywords.length && !titles.length && !cities.length && !excludedWords.length && !salary) {
    throw new Error('EMPTY_SEARCH_GENERATION_RESULT')
  }

  return {
    searchKeywords,
    titles,
    cities,
    experience,
    excludedWords,
    salary,
    summary
  }
}
