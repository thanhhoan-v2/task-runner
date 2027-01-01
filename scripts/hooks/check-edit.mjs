import { spawnSync } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import { join, relative } from 'node:path'

const ROOT = join(import.meta.dirname, '..', '..')
const { tool_input } = JSON.parse(readFileSync(0, 'utf8'))
const file = relative(ROOT, tool_input?.file_path ?? '')

const problems = []
const run = (command, ...args) => {
  const { status, stdout, stderr } = spawnSync(command, args, { cwd: ROOT, encoding: 'utf8' })
  if (status) problems.push((stdout + stderr).trim())
}

if (!file || file.startsWith('..') || !existsSync(join(ROOT, file))) process.exit(0)

const homePath = readFileSync(join(ROOT, file), 'utf8').match(/(?<![\w.~}-])\/(?:Users|home)\/[\w.-]+/)
if (homePath) problems.push(`${file} contains ${homePath[0]}. This repo is public: use ~ or a made-up path.`)
if (/^ui\/[^/]+\.(css|tsx)$/.test(file)) run('node', 'scripts/check-tokens.mjs')

if (problems.length) {
  console.error(problems.join('\n\n'))
  process.exit(2)
}
