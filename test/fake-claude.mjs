#!/usr/bin/env node
import { execFileSync } from 'node:child_process'
import { appendFileSync, readFileSync, writeFileSync } from 'node:fs'

const prompt = readFileSync(0, 'utf8')
const resumed = process.argv[process.argv.indexOf('--resume') + 1]
const isResumed = process.argv.includes('--resume')
const session_id = isResumed ? resumed : 'session-1'
const emit = (event) => console.log(JSON.stringify({ session_id, ...event }))
const result = (fields) => emit({ type: 'result', is_error: false, result: 'did it', total_cost_usd: 0.12, ...fields })
const commit = (message) => {
  execFileSync('git', ['add', '-A'])
  execFileSync('git', ['commit', '-qm', message])
}

emit({ type: 'system', subtype: 'init' })
if (isResumed) {
  appendFileSync('a.txt', `note: ${prompt}\n`)
  commit('fix: follow the note')
  result({ result: `resumed with: ${prompt}`, total_cost_usd: 0.2 })
} else if (prompt.includes('SHOW-BLOCKED')) {
  result({ result: process.argv.slice(process.argv.indexOf('--disallowedTools') + 1).join('\n') })
} else if (prompt.includes('TWO-REPOS')) {
  for (const repo of ['app', 'api']) {
    writeFileSync(`${repo}/a.txt`, `changed ${repo}\n`)
    execFileSync('git', ['-C', repo, 'commit', '-qam', `fix: change ${repo}`])
  }
  writeFileSync('scratch.txt', 'notes\n')
  result()
} else if (prompt.includes('COMMIT')) {
  writeFileSync('a.txt', 'changed\n')
  commit('fix: change a')
  result()
} else if (prompt.includes('LEFTOVER')) {
  writeFileSync('new.txt', 'new\n')
  result()
} else if (prompt.includes('NO-CHANGE')) {
  result({ result: prompt.includes('ASK') ? '**Which screen:** pick one\n1. `plans`\n2. reports\n\n> Paste this' : 'nothing to do' })
} else if (prompt.includes('REPORT-ERROR')) {
  result({ is_error: true, result: 'over budget' })
} else if (prompt.includes('CRASH')) {
  console.error('boom')
  process.exitCode = 7
} else if (prompt.includes('SLOW')) {
  setTimeout(() => result(), 1500)
} else if (prompt.includes('HANG')) {
  emit({ type: 'assistant', message: { content: [{ type: 'tool_use', name: 'Bash', input: { command: 'pnpm typecheck' } }] } })
  setInterval(() => {}, 1000)
}
