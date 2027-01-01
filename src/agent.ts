import { spawn } from 'node:child_process'
import { createWriteStream } from 'node:fs'
import { createInterface } from 'node:readline'
import { finished } from 'node:stream/promises'
import type { Config } from './config.ts'

export type AgentResult = { ok: boolean; text: string; costUsd: number | null }

export type AgentJob = {
  prompt: string
  allowedCommands: string[]
  repoNames: string[]
  lessons: string[]
  worktree: string
  logPath: string
  resume: string | null
  signal?: AbortSignal
  onStart: (pid: number) => void
  onSession: (sessionId: string) => void
  onLog?: () => void
}

const UNATTENDED = `You are running unattended on one task, in a git worktree made for it.
- Nobody can answer questions. If a decision is needed that changes the outcome, stop and say what it is.
- Edit only files under the current directory. If the repo's instructions name another checkout of this repo, use the same relative path here.
- Make the smallest change that completes the task, and run the checks you are allowed to run.
- Commit your work following the repo's commit rules. Never push, merge or deploy.
- Finish with a short summary: what changed, which checks ran with their results, and anything you could not do.`

const GIT_COMMANDS = ['git status *', 'git diff *', 'git log *', 'git show *', 'git ls-files *', 'git ls-tree *', 'git add *', 'git commit *']

// These read-only commands write anywhere on disk with --output.
const GIT_WRITES = ['diff', 'log', 'show'].flatMap((c) => [`git ${c} *--output*`, `git -C * ${c} *--output*`])

const NO_ATTRIBUTION = JSON.stringify({ attribution: { commit: '', pr: '' } })

const withLessons = (lessons: string[]) =>
  lessons.length
    ? `${UNATTENDED}\n\nLessons the user saved from earlier tasks. Follow them unless this task says otherwise:\n${lessons.map((l) => `- ${l.replaceAll('\n', '\n  ')}`).join('\n')}`
    : UNATTENDED

function agentArgs(config: Config, { worktree, resume, allowedCommands, repoNames, lessons }: AgentJob): string[] {
  const gitInRepos = repoNames.flatMap((name) => GIT_COMMANDS.map((c) => c.replace('git ', `git -C ${name} `)))
  const commands = [...GIT_COMMANDS, ...gitInRepos, ...allowedCommands].map((c) => `Bash(${c})`)
  return [
    '--print',
    '--output-format', 'stream-json',
    '--verbose',
    ...(resume ? ['--resume', resume] : []),
    '--model', config.model,
    '--max-budget-usd', String(config.maxBudgetUsd),
    '--setting-sources', 'project',
    '--settings', NO_ATTRIBUTION,
    '--strict-mcp-config',
    '--permission-mode', 'dontAsk',
    '--append-system-prompt', withLessons(lessons),
    '--allowedTools', `Edit(/${worktree}/**)`, ...commands,
    '--disallowedTools', 'Bash(git push *)', 'Bash(gh *)', ...GIT_WRITES.map((c) => `Bash(${c})`),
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

type ClaudeCall = {
  args: string[]
  cwd: string
  prompt: string
  signal?: AbortSignal
  onStart?: (pid: number) => void
  onLine?: (line: string, event: Record<string, unknown> | undefined) => void
}

async function runClaude(config: Config, call: ClaudeCall): Promise<{ event: Record<string, unknown>; code: number | null }> {
  if (call.signal?.aborted) throw new Error('Stopped')
  const child = spawn(config.claudeBin, call.args, { cwd: call.cwd, env: agentEnv() })
  const exited = new Promise<{ code: number | null; signal: string | null }>((resolve, reject) => {
    child.once('error', reject)
    child.once('close', (code, signal) => resolve({ code, signal }))
  })
  if (child.pid) call.onStart?.(child.pid)

  const stop = () => child.kill('SIGTERM')
  call.signal?.addEventListener('abort', stop, { once: true })

  let stderr = ''
  child.stderr.on('data', (chunk) => (stderr = (stderr + chunk).slice(-4000)))
  child.stdin.on('error', () => {})
  child.stdin.end(call.prompt)

  let result: Record<string, unknown> | undefined
  createInterface({ input: child.stdout }).on('line', (line) => {
    const event = parseEvent(line)
    if (event?.type === 'result') result = event
    call.onLine?.(line, event)
  })

  try {
    const { code, signal } = await exited
    if (call.signal?.aborted) throw new Error('Stopped')
    if (signal) throw new Error(`Agent stopped by ${signal}`)
    if (!result) throw new Error(`Agent exited with code ${code} and no result. ${stderr.trim()}`.trim())
    return { event: result, code }
  } finally {
    call.signal?.removeEventListener('abort', stop)
  }
}

export async function runAgent(config: Config, job: AgentJob): Promise<AgentResult> {
  const log = createWriteStream(job.logPath)
  let sessionId: string | undefined
  try {
    const { event, code } = await runClaude(config, {
      args: agentArgs(config, job),
      cwd: job.worktree,
      prompt: job.prompt,
      signal: job.signal,
      onStart: job.onStart,
      onLine: (line, event) => {
        log.write(line + '\n')
        if (typeof event?.session_id === 'string' && event.session_id !== sessionId) {
          sessionId = event.session_id
          job.onSession(sessionId)
        }
        job.onLog?.()
      },
    })
    const result = toResult(event)
    return { ...result, ok: result.ok && code === 0 }
  } finally {
    log.end()
    await finished(log)
  }
}

export type Question = {
  role: string
  prompt: string
  schema: object
  tools: ('Read' | 'Grep' | 'Glob')[]
  cwd: string
  signal?: AbortSignal
  onStart?: (pid: number) => void
}

export async function askClaude(config: Config, question: Question): Promise<{ answer: unknown; costUsd: number | null }> {
  const { event } = await runClaude(config, {
    ...question,
    args: [
      '--print',
      '--output-format', 'stream-json',
      '--verbose',
      '--no-session-persistence',
      '--model', config.reviewModel,
      '--max-budget-usd', String(config.maxBudgetUsd),
      '--setting-sources', 'project',
      '--strict-mcp-config',
      '--permission-mode', 'dontAsk',
      '--tools', question.tools.join(','),
      '--json-schema', JSON.stringify(question.schema),
      '--append-system-prompt', question.role,
    ],
  })
  const { ok, text, costUsd } = toResult(event)
  if (!ok) throw new Error(text)
  return { answer: event.structured_output, costUsd }
}

export function parseEvent(line: string): Record<string, unknown> | undefined {
  try {
    const event: unknown = JSON.parse(line)
    return typeof event === 'object' && event !== null ? (event as Record<string, unknown>) : undefined
  } catch {
    return undefined
  }
}

const toResult = (event: Record<string, unknown>): AgentResult => ({
  ok: event.is_error === false,
  text: typeof event.result === 'string' ? event.result : String(event.subtype ?? 'no result text'),
  costUsd: typeof event.total_cost_usd === 'number' ? event.total_cost_usd : null,
})
