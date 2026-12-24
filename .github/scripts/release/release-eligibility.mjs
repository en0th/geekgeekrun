import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

export const TAG_PREFIX = 'ui-v'
export const VERSION_COMMIT_RE = /^ui-v\d+\.\d+\.\d+(-[\w.]+)?$/
export const SKIP_RELEASE_RE = /\[(skip release|release skip)\]/i
export const RELEASE_RELEVANT_PATHS = [/^packages\//, /^package\.json$/, /^pnpm-lock\.yaml$/]

export function isVersionCommitSubject(subject = '') {
  return VERSION_COMMIT_RE.test(String(subject).trim())
}

export function isSkipReleaseSubject(subject = '') {
  return SKIP_RELEASE_RE.test(String(subject).trim())
}

export function hasReleaseRelevantChanges(files = []) {
  return (files ?? []).some((file) => RELEASE_RELEVANT_PATHS.some((re) => re.test(file)))
}

/**
 * Pure decision function shared by the lightweight Auto Release pre-gate and prepare-release.mjs.
 * Only inspects the commit subject line (never the body) for version / skip markers.
 */
export function evaluateReleaseEligibility({ headSubject = '', commits = [], files = [] } = {}) {
  if (isVersionCommitSubject(headSubject)) {
    return { run: false, reason: 'version-commit' }
  }
  if (isSkipReleaseSubject(headSubject)) {
    return { run: false, reason: 'skip-marker' }
  }
  if (!commits.length || !hasReleaseRelevantChanges(files)) {
    return { run: false, reason: 'no-app-changes' }
  }
  return { run: true, reason: 'eligible' }
}

function createGit(cwd) {
  return (...args) =>
    execFileSync('git', args, {
      cwd,
      encoding: 'utf8',
      maxBuffer: 64 * 1024 * 1024
    }).trim()
}

function isAncestor(git, older, newer) {
  try {
    git('merge-base', '--is-ancestor', older, newer)
    return true
  } catch {
    return false
  }
}

/**
 * Locate the latest released baseline reachable from HEAD:
 * considers both the latest `ui-vX.Y.Z` version commit and the latest reachable `ui-v*` tag,
 * picking whichever is the newer descendant so post-tag hotfixes aren't re-counted.
 */
export function findReleaseBase(cwd = process.cwd()) {
  const git = createGit(cwd)
  let commitBase = null
  try {
    const raw = git(
      'log',
      '-1',
      '--format=%H%x1f%s',
      '--extended-regexp',
      `--grep=^${TAG_PREFIX}[0-9]+\\.[0-9]+\\.[0-9]+`
    )
    const [hash, subject] = raw.split('\x1f')
    if (hash && isVersionCommitSubject(subject)) {
      commitBase = { hash, version: subject.slice(TAG_PREFIX.length) }
    }
  } catch {
    // ignore
  }

  let tagBase = null
  try {
    const tags = git('tag', '--merged', 'HEAD', '--list', `${TAG_PREFIX}*`, '--sort=-v:refname')
      .split('\n')
      .map((t) => t.trim())
      .filter((t) => VERSION_COMMIT_RE.test(t))
    if (tags.length) {
      const tag = tags[0]
      const hash = git('rev-list', '-n', '1', tag)
      if (hash) tagBase = { hash, version: tag.slice(TAG_PREFIX.length) }
    }
  } catch {
    // ignore
  }

  if (commitBase && tagBase) {
    if (commitBase.hash === tagBase.hash) return tagBase
    if (isAncestor(git, commitBase.hash, tagBase.hash)) return tagBase
    return commitBase
  }
  if (tagBase) return tagBase
  if (commitBase) return commitBase
  throw new Error('找不到上一个版本提交或标签（ui-vX.Y.Z），无法确定本次发布的变更范围')
}

export function checkRepositoryReleaseEligibility(cwd = process.cwd()) {
  const git = createGit(cwd)
  const headSubject = git('log', '-1', '--format=%s')
  if (isVersionCommitSubject(headSubject)) {
    return { run: false, reason: 'version-commit', headSubject }
  }
  if (isSkipReleaseSubject(headSubject)) {
    return { run: false, reason: 'skip-marker', headSubject }
  }
  const base = findReleaseBase(cwd)
  const commitHashes = git('rev-list', `${base.hash}..HEAD`).split('\n').filter(Boolean)
  const files = git('diff', '--name-only', base.hash, 'HEAD').split('\n').filter(Boolean)
  return {
    ...evaluateReleaseEligibility({ headSubject, commits: commitHashes, files }),
    headSubject,
    base
  }
}

function main() {
  const result = checkRepositoryReleaseEligibility(process.cwd())
  console.log(JSON.stringify(result))
  const out = process.env.GITHUB_OUTPUT
  if (out) {
    fs.appendFileSync(out, `run=${result.run ? 'true' : 'false'}\nreason=${result.reason}\n`)
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main()
}
