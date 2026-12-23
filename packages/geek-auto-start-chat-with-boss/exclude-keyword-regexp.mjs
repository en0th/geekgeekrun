/**
 * 否定感知的排除关键词匹配与正则构造工具。
 *
 * 避免将职位描述中的「非外包」「不是外包」「不接受外包」「无需驻场」「外包勿扰」
 * 等否定语境误判为命中排除词；若文本别处仍有未被否定的出现，仍正常排除。
 */

/** 否定词；`不`/`无` 排除「不论/不管/不仅/不限/不止/不只」「无论」等非否定用法。 */
const NEGATION_BEFORE =
  '(?:不(?![论管仅限止只])|无(?!论)|非|没|免|勿|拒绝|谢绝|杜绝)'

/** 关键词后紧跟这些词表示「（此类）勿扰/不要」：外包勿扰、驻场免谈。 */
const NEGATION_AFTER = '(?:勿|请勿|免谈|请绕行|绕行|谢绝|拒绝|不)'

/** 否定词与关键词之间最多隔 4 个字，且不得跨标点/空白。 */
const NEGATION_GAP = '[^，。；;,.、！!？?\\s]{0,4}'

function escapeRegExp(text) {
  return String(text).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

/**
 * 判断文本是否以“非否定语境”包含指定屏蔽词（忽略大小写）。
 *
 * @param {string} text
 * @param {string} word
 * @returns {boolean}
 */
export function matchesExcludedWord(text, word) {
  const needle = String(word ?? '').trim()
  if (!needle || typeof text !== 'string' || !text) return false
  const pattern = new RegExp(
    `(?<!${NEGATION_BEFORE}${NEGATION_GAP})${escapeRegExp(needle)}(?!${NEGATION_AFTER})`,
    'i'
  )
  return pattern.test(text)
}

/**
 * 构造「描述里有这些词就排除（但忽略被否定的语境）」的负向先行断言片段（不含 `^`）。
 *
 * @param {string[]} keywords
 * @returns {string}
 */
export function buildExcludeKeywordsLookahead(keywords) {
  const words = [...new Set((keywords ?? []).map((it) => String(it).trim()).filter(Boolean))]
  if (!words.length) return ''
  const alternatives = words.map(escapeRegExp).join('|')
  return `(?!.*(?<!${NEGATION_BEFORE}${NEGATION_GAP})(?:${alternatives})(?!${NEGATION_AFTER}))`
}

const WORD = '[^()\\\\[\\]{}^$.*+?|\\s]+'
const PLAIN_EXCLUDE_LOOKAHEAD = new RegExp(
  `\\(\\?!\\.\\*(?:\\((?:\\?:)?(${WORD}(?:\\|${WORD})*)\\)|(${WORD}))\\)`,
  'g'
)

/**
 * 将朴素排除断言（如 `^(?!.*(外包|驻场))`）幂等升级为否定感知版本。
 * 带正则元字符的复杂断言保持原样不变。
 *
 * @param {string} pattern
 * @returns {string}
 */
export function upgradeExcludeLookaheads(pattern) {
  if (typeof pattern !== 'string' || !pattern) return pattern
  return pattern.replace(PLAIN_EXCLUDE_LOOKAHEAD, (_, grouped, single) =>
    buildExcludeKeywordsLookahead((grouped ?? single).split('|'))
  )
}
