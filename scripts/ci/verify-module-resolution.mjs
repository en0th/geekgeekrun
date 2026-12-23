#!/usr/bin/env node
/**
 * 静态模块解析校验 —— 拦截相对路径与 workspace 内部引用（@geekgeekrun/*）断链。
 *
 * 用法：
 *   node scripts/ci/verify-module-resolution.mjs
 *   node scripts/ci/verify-module-resolution.mjs --verbose
 */
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const VERBOSE = process.argv.includes('--verbose')

const SOURCE_EXT = new Set(['.mjs', '.js', '.mts', '.ts', '.cjs'])
const SKIP_DIR = new Set(['node_modules', 'dist', 'out', '.git', 'build', 'resources', 'coverage'])
const EXT_CANDIDATES = ['', '.mjs', '.js', '.mts', '.ts', '.cjs', '.json', '.vue', '.css', '.scss', '.d.mts', '.d.ts', '.d.cts']

const TS_EXT_REWRITE = new Map([
  ['.js', ['.ts', '.tsx', '.js']],
  ['.mjs', ['.mts', '.mjs']],
  ['.cjs', ['.cts', '.cjs']]
])

function readWorkspacePackages() {
  const map = new Map()
  const base = path.join(ROOT, 'packages')
  for (const entry of fs.readdirSync(base, { withFileTypes: true })) {
    if (!entry.isDirectory()) continue
    const pj = path.join(base, entry.name, 'package.json')
    if (!fs.existsSync(pj)) continue
    try {
      const { name } = JSON.parse(fs.readFileSync(pj, 'utf-8'))
      if (name) map.set(name, path.join(base, entry.name))
    } catch {
      // ignore invalid package.json
    }
  }
  return map
}

function* walk(dir) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.name.startsWith('.') || SKIP_DIR.has(entry.name)) continue
    const full = path.join(dir, entry.name)
    if (entry.isDirectory()) {
      yield* walk(full)
    } else if (SOURCE_EXT.has(path.extname(entry.name))) {
      yield full
    }
  }
}

function extractSpecifiers(src) {
  const out = new Set()
  const patterns = [
    /(?:^|[\s;}])(?:import|export)\s[^'"();]*?from\s*['"]([^'"]+)['"]/g,
    /(?:^|[\s;}])import\s*['"]([^'"]+)['"]/g,
    /\bimport\(\s*['"]([^'"]+)['"]\s*\)/g
  ]
  for (const re of patterns) {
    let m
    while ((m = re.exec(src)) !== null) out.add(m[1])
  }
  return out
}

const stripViteQuery = (spec) => spec.replace(/\?.*$/, '')
const isFile = (p) => fs.existsSync(p) && fs.statSync(p).isFile()

function resolveFileish(absNoExt) {
  const ext = path.extname(absNoExt)
  const rewrites = TS_EXT_REWRITE.get(ext)
  if (rewrites) {
    const stem = absNoExt.slice(0, -ext.length)
    for (const alt of rewrites) {
      if (isFile(stem + alt)) return stem + alt
    }
  }
  for (const e of EXT_CANDIDATES) {
    const p = absNoExt + e
    if (isFile(p)) return p
  }
  for (const e of EXT_CANDIDATES.slice(1)) {
    const p = path.join(absNoExt, 'index' + e)
    if (isFile(p)) return p
  }
  return null
}

const workspace = readWorkspacePackages()
const failures = []
let checked = 0

for (const file of walk(path.join(ROOT, 'packages'))) {
  const base = path.basename(file)
  if (/\.(test|spec)\.[cm]?[jt]s$/.test(base)) continue
  const src = fs.readFileSync(file, 'utf-8')

  for (const spec of extractSpecifiers(src)) {
    let target = null
    const specToResolve = stripViteQuery(spec)

    if (specToResolve.startsWith('.')) {
      target = path.resolve(path.dirname(file), specToResolve)
    } else if (specToResolve.startsWith('@geekgeekrun/')) {
      const [scope, name, ...rest] = specToResolve.split('/')
      const pkgDir = workspace.get(`${scope}/${name}`)
      if (!pkgDir) {
        failures.push({ file, spec, why: `workspace 里没有名为 ${scope}/${name} 的包` })
        continue
      }
      if (rest.length === 0) continue
      target = path.join(pkgDir, ...rest)
    } else {
      continue
    }

    checked += 1
    let resolved = resolveFileish(target)

    if (!resolved && target.includes(`${path.sep}dist${path.sep}`)) {
      resolved = resolveFileish(
        target.replace(`${path.sep}dist${path.sep}`, `${path.sep}src${path.sep}`)
      )
    }
    if (!resolved && target.includes(`${path.sep}dist-examples${path.sep}`)) {
      resolved = resolveFileish(
        target.replace(`${path.sep}dist-examples${path.sep}`, `${path.sep}examples${path.sep}`)
      )
    }

    if (!resolved) {
      failures.push({ file, spec, why: '找不到对应文件（已试扩展名补全与 /index.*）' })
    } else if (VERBOSE) {
      console.log(`  ok  ${path.relative(ROOT, file)}  ->  ${spec}`)
    }
  }
}

console.log(`静态模块解析校验：共检查 ${checked} 个内部引用（相对路径 + @geekgeekrun/*）`)

if (failures.length === 0) {
  console.log('PASS: 全部内部引用均可解析')
  process.exit(0)
}

console.error(`FAIL: ${failures.length} 个引用解析不到：`)
for (const f of failures) {
  console.error(`  ${path.relative(ROOT, f.file)} -> ${f.spec} (${f.why})`)
}
process.exit(1)
