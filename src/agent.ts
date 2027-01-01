import { spawn } from 'node:child_process'
import { createWriteStream } from 'node:fs'
import { createInterface } from 'node:readline'
import { finished } from 'node:stream/promises'
import type { Config } from './config.ts'
import type { Task } from './store.ts'

export type AgentResult = { ok: boolean; text: string; costUsd: number | null; sessionId: string | null }

const UNATTENDED = `You are running unattended on one task, in a git worktree made for it.
- Nobody can answer questions. If a decision is needed that changes the outcome, stop and say what it is.
- Edit only files under the current directory. If the repo's instructions name another checkout of this repo, use the same relative path here.
- Make the smallest change that completes the task, and run the checks you are allowed to run.
- Commit your work following the repo's commit rules. Never push, merge or deploy.
- Finish with a short summary: what changed, which checks ran with their results, and anything you could not do.`

const GIT_COMMANDS = ['git status *', 'git diff *', 'git log *', 'git show *', 'git grep *', 'git add *', 'git commit *']

export function agentArgs(config: Config, worktree: string): string[] {
  const commands = [...GIT_COMMANDS, ...config.allowedCommands].map((c) => `Bash(${c})`)
  return [
    '--print',
    '--output-format', 'stream-json',
    '--verbose',
    '--model', config.model,
    '--max-budget-usd', String(config.maxBudgetUsd),
    '--setting-sources', 'project',
    '--strict-mcp-config',
    '--permission-mode', 'dontAsk',
    '--append-system-prompt', UNATTENDED,
    '--allowedTools', `Edit(/${worktree}/**)`, ...commands,
    '--disallowedTools', 'Bash(git push *)', 'Bash(gh *)',
  ]
}

function agentEnv(): NodeJS.ProcessEnv {
  // CLAUDE_CODE_* describes the session or mods of whoever started the runner, not the agent's.
  return Object.fromEntries(
    Object.entries(process.env).filter(
      ([key]) => key !== 'CLAUDECODE' && (!key.startsWith('CLAUDE_CODE_') || key === 'CLAUDE_CODE_OAUTH_TOKEN'),
    ),
  )
}

export async function runAgent(
  config: Config,
  task: Task,
  worktree: string,
  logPath: string,
  onStart: (pid: number) => void,
): Promise<AgentResult> {
  const child = spawn(config.claudeBin, agentArgs(config, worktree), { cwd: worktree, env: agentEnv() })
  const log = createWriteStream(logPath)
  const exited = new Promise<{ code: number | null; signal: string | null }>((resolve, reject) => {
    child.once('error', reject)
    child.once('close', (code, signal) => resolve({ code, signal }))
  })
  if (child.pid) onStart(child.pid)

  const stop = () => child.kill('SIGTERM')
  process.once('SIGINT', stop)
  process.once('SIGTERM', stop)

  let stderr = ''
  child.stderr.on('data', (chunk) => (stderr = (stderr + chunk).slice(-4000)))
  child.stdin.on('error', () => {})
  child.stdin.end([task.title, task.details].filter(Boolean).join('\n\n'))

  let result: AgentResult | undefined
  const lines = createInterface({ input: child.stdout })
  lines.on('line', (line) => {
    log.write(line + '\n')
    result = parseResult(line) ?? result
  })

  try {
    const { code, signal } = await exited
    if (signal) throw new Error(`Agent stopped by ${signal}`)
    if (!result) throw new Error(`Agent exited with code ${code} and no result. ${stderr.trim()}`.trim())
    return { ...result, ok: result.ok && code === 0 }
  } finally {
    process.off('SIGINT', stop)
    process.off('SIGTERM', stop)
    log.end()
    await finished(log)
  }
}

export function parseResult(line: string): AgentResult | undefined {
  let event: unknown
  try {
    event = JSON.parse(line)
  } catch {
    return undefined
  }
  if (typeof event !== 'object' || event === null) return undefined
  const e = event as Record<string, unknown>
  if (e.type !== 'result') return undefined
  return {
    ok: e.is_error === false,
    text: typeof e.result === 'string' ? e.result : String(e.subtype ?? 'no result text'),
    costUsd: typeof e.total_cost_usd === 'number' ? e.total_cost_usd : null,
    sessionId: typeof e.session_id === 'string' ? e.session_id : null,
  }
}
