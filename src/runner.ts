import { exec } from 'node:child_process'
import { existsSync, mkdirSync, readdirSync, realpathSync, rmSync } from 'node:fs'
import { basename, join } from 'node:path'
import { runAgent } from './agent.ts'
import { type Config, settingsFor } from './config.ts'
import { messageOf, UserError } from './errors.ts'
import { commitLeftovers, createWorktree, fastForward, headCommit, isDirty, prepareSquash, removeWorktree } from './git.ts'
import { isSameProcessAlive, killIfCommandMentions, processIdentity } from './processes.ts'
import { allowedCommandsIn, reposIn } from './repos.ts'
import { reviewChanges } from './review.ts'
import type { Checkout, Claimed, Run, Store, Task, TaskStatus } from './store.ts'

export type RunOptions = { signal?: AbortSignal; onLog?: () => void }

type Workspace = { worktree: string; checkouts: Checkout[] }

const CONTINUE = 'Your previous run on this task was cut short. Check the state of the worktree and finish the task.'

const severalRepos = (names: string[]) => `This directory holds separate git repos: ${names.join(', ')}.
- Before changing a repo, read its AGENTS.md or CLAUDE.md if it has one.
- Use \`git -C <repo> ...\` for git, and commit in each repo you change. Run other commands as \`cd <repo> && ...\`.
- Files outside these repos are thrown away.`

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
    const workspace = earlier ? workspaceOf(earlier) : await newWorkspace(config, store, task, run)
    const { worktree, checkouts } = workspace
    const logs = join(config.home, 'logs')
    mkdirSync(logs, { recursive: true })
    const logPath = join(logs, `task-${task.id}-run-${run.id}.ndjson`)
    store.updateRun(run.id, { ...workspace, log_path: logPath })
    for (const { repo, path } of earlier ? [] : checkouts) {
      const { setup } = settingsFor(config, repo)
      if (setup) await runSetup(setup, path, options.signal)
    }
    const repos = checkouts.map((c) => c.repo)
    const repoNames = repos.length > 1 ? repos.map((r) => basename(r)) : []

    const firstPrompt = [task.title, task.details, run.note, repoNames.length && severalRepos(repoNames)].filter(Boolean).join('\n\n')
    const agent = await runAgent(config, {
      prompt: earlier ? (run.note ?? CONTINUE) : firstPrompt,
      worktree,
      allowedCommands: allowedCommandsIn(config, task.repo, repos),
      repoNames,
      lessons: store.lessonsFor(task.repo).map((l) => l.text),
      logPath,
      resume: earlier?.session_id ?? null,
      signal: options.signal,
      onLog: options.onLog,
      onStart: (pid) => store.updateRun(run.id, { pid }),
      onSession: (session_id) => store.updateRun(run.id, { session_id }),
    })
    store.updateRun(run.id, { cost_usd: agent.costUsd, result: agent.text })
    if (agent.ok) for (const { path } of checkouts) await commitLeftovers(path, task.title)
    if (agent.ok && config.review) {
      options.onLog?.()
      await reviewChanges(config, store, task, options.signal)
    }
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

async function newWorkspace(config: Config, store: Store, task: Task, run: Run): Promise<Workspace> {
  const repos = reposIn(task.repo)
  if (!repos.length) throw new UserError(`No git repos in ${task.repo}`)
  const worktrees = join(config.home, 'worktrees')
  mkdirSync(worktrees, { recursive: true })
  const name = `task-${task.id}-run-${run.id}`
  const worktree = join(realpathSync(worktrees), name)
  const checkouts = await Promise.all(
    repos.map(async (repo): Promise<Checkout> => ({
      repo,
      path: repo === task.repo ? worktree : join(worktree, basename(repo)),
      branch: `task-runner/${name}`,
      base: await headCommit(repo),
      merged: null,
    })),
  )
  // Saved before anything is created, so discarding can clean up a half-made workspace.
  store.updateRun(run.id, { worktree, checkouts })
  for (const { repo, path, branch, base } of checkouts) await createWorktree(repo, path, branch, base)
  return { worktree, checkouts }
}

function workspaceOf(run: Run | undefined): Workspace {
  if (!run?.worktree || !run.checkouts.length) throw new UserError('This task has no worktree')
  return { worktree: run.worktree, checkouts: run.checkouts }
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

async function cleanUp(store: Store, id: number, force: boolean): Promise<void> {
  const runs = store.runs(id)
  const checkouts = new Map(runs.flatMap((r) => r.checkouts).map((c) => [c.path, c]))
  for (const { repo, path, branch } of checkouts.values()) await removeWorktree(repo, path, branch, force)
  for (const folder of new Set(runs.flatMap((r) => r.worktree ?? []))) {
    if (existsSync(folder) && (force || !readdirSync(folder).length)) rmSync(folder, { recursive: true })
  }
}

export async function approve(store: Store, id: number): Promise<void> {
  const task = requireStatus(store, id, 'review')
  const run = store.latestRun(id)!
  const { checkouts } = workspaceOf(run)
  for (const { path } of checkouts) {
    if (existsSync(path) && (await isDirty(path)))
      throw new UserError(`The worktree has edits that are not committed: ${path}. Commit or remove them, then approve again.`)
  }

  // Every repo is checked before any is changed, so a conflict in one leaves them all as they were.
  const ready: { checkout: Checkout; commit: string }[] = []
  for (const checkout of checkouts.filter((c) => !c.merged)) {
    const commit = await prepareSquash(checkout.repo, checkout.base, checkout.branch, task.title).catch((error) => {
      throw error instanceof UserError && checkouts.length > 1
        ? new UserError(`${basename(checkout.repo)}: ${error.message}`)
        : error
    })
    if (commit) ready.push({ checkout, commit })
  }
  for (const { checkout, commit } of ready) {
    await fastForward(checkout.repo, commit)
    checkout.merged = commit
    store.updateRun(run.id, { checkouts })
  }
  store.markDone(id)
  await cleanUp(store, id, false)
}

export function sendBack(store: Store, id: number, note: string, lesson = ''): void {
  const task = requireStatus(store, id, 'review', 'failed')
  if (task.status === 'review' && !note.trim()) throw new UserError('Say what should change')
  if (lesson.trim()) store.addLesson(task, lesson)
  store.requeue(id, note.trim() || null)
}

export async function discard(store: Store, id: number): Promise<void> {
  requireStatus(store, id, 'todo', 'review', 'failed')
  await cleanUp(store, id, true)
  store.deleteTask(id)
}
