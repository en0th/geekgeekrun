import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { execFileSync } from 'node:child_process'
import {
  evaluateReleaseEligibility,
  checkRepositoryReleaseEligibility,
  findReleaseBase
} from '../release-eligibility.mjs'

test('evaluateReleaseEligibility skips version commits, [skip release]/[release skip], and non-app changes', () => {
  assert.deepEqual(
    evaluateReleaseEligibility({ headSubject: 'ui-v0.25.0', commits: ['a'], files: ['packages/ui/a.ts'] }),
    { run: false, reason: 'version-commit' }
  )
  assert.deepEqual(
    evaluateReleaseEligibility({
      headSubject: 'fix(pm): daemon hotfix [skip release]',
      commits: ['a'],
      files: ['packages/pm/daemon.js']
    }),
    { run: false, reason: 'skip-marker' }
  )
  assert.deepEqual(
    evaluateReleaseEligibility({
      headSubject: 'chore: tweak [RELEASE SKIP]',
      commits: ['a'],
      files: ['packages/pm/daemon.js']
    }),
    { run: false, reason: 'skip-marker' }
  )
  assert.deepEqual(
    evaluateReleaseEligibility({
      headSubject: 'docs: update workflow and readme',
      commits: ['a'],
      files: ['.github/workflows/auto-release.yml', 'README.md']
    }),
    { run: false, reason: 'no-app-changes' }
  )
  assert.deepEqual(
    evaluateReleaseEligibility({
      headSubject: 'feat: add new filter',
      commits: ['a'],
      files: ['packages/ui/src/renderer/src/App.vue']
    }),
    { run: true, reason: 'eligible' }
  )
})

test('checkRepositoryReleaseEligibility inspects only subject line and respects newer ui-v* tags over earlier version commits', (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ggr-rel-elig-'))
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }))
  const git = (...args) =>
    execFileSync('git', args, {
      cwd: dir,
      encoding: 'utf8',
      env: {
        ...process.env,
        GIT_AUTHOR_NAME: 'test',
        GIT_AUTHOR_EMAIL: 'test@example.com',
        GIT_COMMITTER_NAME: 'test',
        GIT_COMMITTER_EMAIL: 'test@example.com'
      }
    }).trim()

  git('init')
  fs.mkdirSync(path.join(dir, 'packages/ui'), { recursive: true })
  fs.writeFileSync(path.join(dir, 'packages/ui/a.js'), 'v1\n')
  git('add', '.')
  git('commit', '-m', 'ui-v0.25.0')

  // Simulate post-version hotfix tagged as ui-v0.25.0
  fs.writeFileSync(path.join(dir, 'packages/ui/a.js'), 'v2\n')
  git('add', '.')
  git('commit', '-m', 'fix: hotfix [skip release]')
  git('tag', 'ui-v0.25.0')
  const taggedSha = git('rev-parse', 'HEAD')

  assert.equal(findReleaseBase(dir).hash, taggedSha)
  assert.equal(checkRepositoryReleaseEligibility(dir).run, false)
  assert.equal(checkRepositoryReleaseEligibility(dir).reason, 'skip-marker')

  // A subsequent workflow-only commit without [skip release] must still skip because taggedSha already shipped packages/ui/a.js
  fs.mkdirSync(path.join(dir, '.github/workflows'), { recursive: true })
  fs.writeFileSync(path.join(dir, '.github/workflows/auto-release.yml'), 'name: test\n')
  git('add', '.')
  git('commit', '-m', 'ci: tune workflow')
  assert.equal(checkRepositoryReleaseEligibility(dir).run, false)
  assert.equal(checkRepositoryReleaseEligibility(dir).reason, 'no-app-changes')

  // A real app change whose BODY mentions [skip release] must still be eligible
  fs.writeFileSync(path.join(dir, 'packages/ui/a.js'), 'v3\n')
  git('add', '.')
  git('commit', '-m', 'feat: real app feature', '-m', 'Note: do not use [skip release] for features')
  assert.equal(checkRepositoryReleaseEligibility(dir).run, true)
  assert.equal(checkRepositoryReleaseEligibility(dir).reason, 'eligible')
})
