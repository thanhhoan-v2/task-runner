#!/usr/bin/env node
import { execFileSync } from 'node:child_process'
import { readFileSync, writeFileSync } from 'node:fs'

const prompt = readFileSync(0, 'utf8')
const emit = (event) => console.log(JSON.stringify(event))
const result = (fields) =>
  emit({ type: 'result', is_error: false, result: 'did it', total_cost_usd: 0.12, session_id: 'session-1', ...fields })

emit({ type: 'system', subtype: 'init' })
if (prompt.includes('COMMIT')) {
  writeFileSync('a.txt', 'changed\n')
  execFileSync('git', ['commit', '-qam', 'fix: change a'])
  result()
} else if (prompt.includes('LEFTOVER')) {
  writeFileSync('new.txt', 'new\n')
  result()
} else if (prompt.includes('NO-CHANGE')) {
  result({ result: 'nothing to do' })
} else if (prompt.includes('REPORT-ERROR')) {
  result({ is_error: true, result: 'over budget' })
} else if (prompt.includes('CRASH')) {
  console.error('boom')
  process.exitCode = 7
} else if (prompt.includes('SLOW')) {
  setTimeout(() => result(), 1500)
}
