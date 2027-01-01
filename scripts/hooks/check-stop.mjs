import { execFileSync, spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const ROOT = join(import.meta.dirname, '..', '..')
const WATCHED = ['src', 'ui', 'test', 'scripts', 'package.json', 'tsconfig.json']
const { stop_hook_active } = JSON.parse(readFileSync(0, 'utf8'))

// Task worktrees may have no dependencies installed; the checks cannot run there.
if (stop_hook_active || !existsSync(join(ROOT, 'node_modules'))) process.exit(0)

const git = (...args) => execFileSync('git', args, { cwd: ROOT, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 })
const untracked = git('ls-files', '--others', '--exclude-standard', '--', ...WATCHED).split('\n').filter(Boolean)
const changes = git('diff', 'HEAD', '--', ...WATCHED) + untracked.map((f) => f + readFileSync(join(ROOT, f), 'utf8')).join('')
if (!changes) process.exit(0)

const id = (text) => createHash('sha1').update(text).digest('hex')
const passedFile = join(tmpdir(), `task-runner-check-${id(ROOT)}`)
if (existsSync(passedFile) && readFileSync(passedFile, 'utf8') === id(changes)) process.exit(0)

const { status, stdout, stderr } = spawnSync('pnpm', ['check'], { cwd: ROOT, encoding: 'utf8' })
if (status) {
  console.error(`pnpm check fails on the uncommitted changes. Fix it before finishing, or say why it cannot pass.\n\n${(stdout + stderr).trim().slice(-4000)}`)
  process.exit(2)
}
writeFileSync(passedFile, id(changes))
