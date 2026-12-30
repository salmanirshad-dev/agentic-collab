// Refuse accidental inclusion of private state. Never print matching contents.
import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
const git = (...args) => execFileSync('git', args, { encoding: 'utf8' })
const privatePath =
  /(^|\/)(\.env[^/]*|\.agents|\.agentic-collab|\.private|\.npmrc|\.vercel|\.temp|\.branches|mcp_config\.json|[^/]+\.(?:key|p12|pem|pfx|tgz|log))($|\/)/i
const sensitive = [
  /\bsb_(?:secret|publishable)_[\w-]{12,}/,
  /\b(?:gh[pousr]_|github_pat_|npm_)[\w-]{28,}/,
  /\bBearer\s+[\w.-]{30,}/i,
  /\bAC-[\w-]{24}\b/,
  /-----BEGIN [A-Z ]*PRIVATE KEY-----/,
  /\beyJ[\w-]{16,}\.[\w-]{12,}\.[\w-]{10,}/,
  /postgres(?:ql)?:\/\/[^\s/]+:[^\s/]+@/i,
]
const checked = new Set()
const errors = new Set()
function inspect(file, ref) {
  if (privatePath.test(file)) errors.add(file)
  if (checked.has(ref)) return
  checked.add(ref)
  const data = git('cat-file', 'blob', ref)
  if (sensitive.some((re) => re.test(data))) errors.add(file)
}
for (const line of git('ls-files', '-s', '-z').split('\0').filter(Boolean)) {
  const [info, file] = line.split('\t')
  inspect(file, info.split(' ')[1])
}
if (process.argv.includes('--history')) {
  for (const commit of git('rev-list', '--all').trim().split('\n').filter(Boolean)) {
    for (const entry of git('ls-tree', '-rz', commit).split('\0').filter(Boolean)) {
      const [info, file] = entry.split('\t')
      inspect(file, info.split(' ')[2])
    }
  }
}
const [pkg] = JSON.parse(
  execFileSync('npm', ['pack', '--dry-run', '--json', '--ignore-scripts'], {
    cwd: 'cli',
    encoding: 'utf8',
  }),
)
const expected = ['LICENSE', 'README.md', 'hook.mjs', 'index.mjs', 'package.json', 'rule.md']
if (JSON.stringify(pkg.files.map((f) => f.path).sort()) !== JSON.stringify(expected))
  errors.add('cli package file list')
for (const { path } of pkg.files) {
  const data = readFileSync('cli/' + path, 'utf8')
  if (sensitive.some((re) => re.test(data))) errors.add('cli/' + path)
}
if (errors.size) {
  console.error('Review these files before release:', [...errors])
  process.exitCode = 1
} else
  console.log(
    'Checked',
    checked.size,
    'Git blobs and',
    pkg.files.length,
    'package files. No matches for configured private paths or credential patterns.',
  )
