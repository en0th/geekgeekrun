export const MANAGED_MARKER = 'managed-by: en0th-geekgeekrun'

export function readSkillVersion(raw) {
  if (typeof raw !== 'string') return null
  const fm = raw.match(/^---\r?\n([\s\S]*?)\r?\n---/)
  if (!fm) return null
  const m = fm[1].match(/^\s*version\s*:\s*['"]?([0-9]+\.[0-9]+\.[0-9]+(?:[-+][0-9A-Za-z.-]+)?)['"]?\s*$/m)
  return m ? m[1] : null
}

export function readSkillManaged(raw) {
  if (typeof raw !== 'string') return false
  return raw.includes(MANAGED_MARKER)
}

function parseSemver(v) {
  const clean = String(v ?? '').split(/[-+]/)[0]
  const parts = clean.split('.').map((n) => Number.parseInt(n, 10))
  return [parts[0] || 0, parts[1] || 0, parts[2] || 0]
}

export function compareVersions(a, b) {
  const pa = parseSemver(a)
  const pb = parseSemver(b)
  for (let i = 0; i < 3; i += 1) {
    if (pa[i] !== pb[i]) return pa[i] - pb[i]
  }
  return 0
}

export function withManagedMarker(content) {
  if (readSkillManaged(content)) return content
  if (/^---\r?\n/.test(content)) {
    return content.replace(/^---\r?\n/, `---\n${MANAGED_MARKER}\n`)
  }
  return `<!-- ${MANAGED_MARKER} -->\n${content}`
}
