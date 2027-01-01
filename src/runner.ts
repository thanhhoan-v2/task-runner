import { exec } from 'node:child_process'
import { existsSync, mkdirSync, realpathSync } from 'node:fs'
import { join } from 'node:path'
import { runAgent } from './agent.ts'
import { type Config, settingsFor } from './config.ts'
import { messageOf, UserError } from './errors.ts'
import { commitLeftovers, createWorktree, headCommit, isDirty, removeWorktree, squashOnto } from './git.ts'
import { isSameProcessAlive, killIfCommandMentions, processIdentity } from './processes.ts'
import type { Claimed, Run, Store, Task, TaskStatus } from './store.ts'

export type RunOptions = { signal?: AbortSignal; onLog?: () => void }

type Workspace = { worktree: string; branch: string; base_commit: string }

const CONTINUE = 'Your previous run on this task was cut short. Check the state of the worktree and finish the task.'

export function claimNext(store: Store, taskId?: number): Claimed | undefined {
  recoverInterrupted(store)
  return store.claim(processIdentity(process.pid), taskId)
}

export async function runNext(config: Config, store: Store, taskId?: number, options: RunOptions = {}): Promise<Task | undefined> {
  const claimed = claimNext(store, taskId)
  return claimed && execute(config, store, claimed, options)
}

export async function execute(config: Config, store: Store, { task, run }: Claimed, options: RunOptions = {}): Promise<Task> {
  try {
    const earlier = store.runs(task.id).findLast((r) => r.id < run.id && r.session_id && r.worktree && existsSync(r.worktree))
    const workspace = earlier ? workspaceOf(earlier) : await newWorkspace(config, task, run)
    const logs = join(config.home, 'logs')
    mkdirSync(logs, { recursive: true })
    const logPath = join(logs, `task-${task.id}-run-${run.id}.ndjson`)
    store.updateRun(run.id, { ...workspace, log_path: logPath })
    const { setup, allowedCommands } = settingsFor(config, task.repo)
    if (!earlier && setup) await runSetup(setup, workspace.worktree, options.signal)

    const firstPrompt = [task.title, task.details, run.note].filter(Boolean).join('\n\n')
    const agent = await runAgent(config, {
      prompt: earlier ? (run.note ?? CONTINUE) : firstPrompt,
      worktree: workspace.worktree,
      allowedCommands,
      logPath,
      resume: earlier?.session_id ?? null,
      signal: options.signal,
      onLog: options.onLog,
      onStart: (pid) => store.updateRun(run.id, { pid }),
      onSession: (session_id) => store.updateRun(run.id, { session_id }),
    })
    store.updateRun(run.id, { cost_usd: agent.costUsd, result: agent.text })
    if (agent.ok) await commitLeftovers(workspace.worktree, task.title)
    store.finish(run, agent.ok ? 'review' : 'failed', { error: agent.ok ? null : agent.text })
  } catch (error) {
    store.finish(run, 'failed', { error: messageOf(error) })
  }
  return store.task(task.id)!
}

function runSetup(command: string, cwd: string, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    exec(command, { cwd, signal, maxBuffer: 64 * 1024 * 1024 }, (error, stdout, stderr) => {
      if (signal?.aborted) reject(new Error('Stopped'))
      else if (error) reject(new Error(`Setup failed: ${command}\n${(stderr + stdout).trim().slice(-2000)}`))
      else resolve()
    })
  })
}

async function newWorkspace(config: Config, task: Task, run: Run): Promise<Workspace> {
  const worktrees = join(config.home, 'worktrees')
  mkdirSync(worktrees, { recursive: true })
  const name = `task-${task.id}-run-${run.id}`
  const worktree = join(realpathSync(worktrees), name)
  const branch = `task-runner/${name}`
  const base_commit = await headCommit(task.repo)
  await createWorktree(task.repo, worktree, branch, base_commit)
  return { worktree, branch, base_commit }
}

export function workspaceOf(run: Run | undefined): Workspace {
  if (!run?.worktree || !run.branch || !run.base_commit) throw new UserError('This task has no worktree')
  return { worktree: run.worktree, branch: run.branch, base_commit: run.base_commit }
}

export function recoverInterrupted(store: Store): void {
  for (const task of store.tasks().filter((t) => t.status === 'running')) {
    const run = store.latestRun(task.id)!
    if (run.runner && isSameProcessAlive(run.runner)) continue
    if (run.pid && run.worktree) killIfCommandMentions(run.pid, run.worktree)
    store.finish(run, 'failed', { error: 'Interrupted: the task runner stopped before the agent finished' })
  }
}

function requireStatus(store: Store, id: number, ...allowed: TaskStatus[]): Task {
  const task = store.task(id)
  if (!task) throw new UserError(`No task ${id}`)
  if (!allowed.includes(task.status)) throw new UserError(`Task ${id} is in ${task.status}, so this action does not apply`)
  return task
}

async function cleanUp(store: Store, { id, repo }: Task, force: boolean): Promise<void> {
  const workspaces = new Map(store.runs(id).filter((r) => r.worktree && r.branch).map((r) => [r.worktree!, r.branch!]))
  for (const [worktree, branch] of workspaces) await removeWorktree(repo, worktree, branch, force)
}

export async function approve(store: Store, id: number): Promise<void> {
  const task = requireStatus(store, id, 'review')
  const { worktree, branch, base_commit } = workspaceOf(store.latestRun(id))
  if (existsSync(worktree) && (await isDirty(worktree)))
    throw new UserError(`The worktree has edits that are not committed: ${worktree}. Commit or remove them, then approve again.`)
  store.markDone(id, await squashOnto(task.repo, base_commit, branch, task.title))
  await cleanUp(store, task, false)
}

export function sendBack(store: Store, id: number, note: string): void {
  const task = requireStatus(store, id, 'review', 'failed')
  if (task.status === 'review' && !note.trim()) throw new UserError('Say what should change')
  store.requeue(id, note.trim() || null)
}

export async function discard(store: Store, id: number): Promise<void> {
  const task = requireStatus(store, id, 'todo', 'review', 'failed')
  await cleanUp(store, task, true)
  store.deleteTask(id)
}
