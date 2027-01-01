import type { Config } from './config.ts'
import { basename } from 'node:path'
import { countFiles, diffOf } from './changes.ts'
import { UserError } from './errors.ts'
import { type LogEntry, readLog } from './log.ts'
import { approve, claimNext, discard, execute, recoverInterrupted, sendBack } from './runner.ts'
import { listRepos, readBranch, type RepoInfo } from './repos.ts'
import type { Run, Store, Task } from './store.ts'

export type TaskSummary = Task & {
  costUsd: number | null
  startedAt: string | null
  error: string | null
  filesChanged: number | null
  activity: LogEntry | null
}
export type BoardState = { autoRun: boolean; tasks: TaskSummary[] }
export type RepoChoices = { defaultRepo: string; repos: RepoInfo[] }
export type MergeTarget = { name: string; branch: string | null }
export type TaskDetail = { task: TaskSummary; targets: MergeTarget[]; runs: Run[]; diff: string | null; log: LogEntry[] }

// Claude reports a resumed session's cost as a running total that includes its earlier runs.
export function totalCost(runs: Run[]): number | null {
  const perSession = new Map<string, number>()
  for (const { session_id, cost_usd } of runs) {
    if (session_id && cost_usd !== null) perSession.set(session_id, Math.max(cost_usd, perSession.get(session_id) ?? 0))
  }
  return perSession.size ? perSession.values().reduce((a, b) => a + b, 0) : null
}

export class Board {
  private config: Config
  private store: Store
  private onChange: () => void
  private autoRun = false
  private changedFiles = new Map<number, ReturnType<typeof countFiles>>()
  private active: { taskId: number; abort: AbortController; done: Promise<void> } | undefined

  constructor(config: Config, store: Store, onChange: () => void) {
    this.config = config
    this.store = store
    this.onChange = onChange
    recoverInterrupted(store)
  }

  private async summary(task: Task): Promise<TaskSummary> {
    const runs = this.store.runs(task.id)
    const last = runs.at(-1)
    return {
      ...task,
      costUsd: totalCost(runs),
      startedAt: last?.started_at ?? null,
      error: task.status === 'failed' ? (last?.error ?? null) : null,
      filesChanged: task.status === 'review' && last ? await this.countAllFiles(last) : null,
      activity: task.status === 'running' ? (readLog(last?.log_path).at(-1) ?? null) : null,
    }
  }

  private filesByRepo(run: Run): ReturnType<typeof countFiles> {
    const known = this.changedFiles.get(run.id)
    if (known) return known
    const counts = countFiles(run.checkouts)
    this.changedFiles.set(run.id, counts)
    return counts
  }

  private countAllFiles = (run: Run) =>
    this.filesByRepo(run).then(
      (counts) => counts.reduce((sum, c) => sum + c.files, 0),
      () => null,
    )

  private async mergeTargets(run: Run): Promise<MergeTarget[]> {
    const changed = (await this.filesByRepo(run)).filter((c) => c.files > 0)
    return changed.map(({ repo }) => ({ name: basename(repo), branch: readBranch(repo) }))
  }

  async state(): Promise<BoardState> {
    return { autoRun: this.autoRun, tasks: await Promise.all(this.store.tasks().map((t) => this.summary(t))) }
  }

  repos(): RepoChoices {
    return { defaultRepo: this.config.repo, repos: listRepos(this.config) }
  }

  async detail(id: number): Promise<TaskDetail | undefined> {
    const task = this.store.task(id)
    if (!task) return undefined
    const runs = this.store.runs(id)
    const last = runs.at(-1)
    return {
      task: await this.summary(task),
      targets: task.status === 'review' && last ? await this.mergeTargets(last) : [],
      runs,
      diff: last && (task.status === 'review' || task.status === 'done') ? await diffOf(task, last) : null,
      log: readLog(runs.at(-1)?.log_path),
    }
  }

  add(repo: string, title: string, details: string): Task {
    if (!listRepos(this.config).some((r) => r.path === repo)) throw new UserError('Choose a repo from the list')
    const task = this.store.addTask(repo, title, details)
    this.continueQueue()
    this.onChange()
    return task
  }

  start(id?: number): boolean {
    const claimed = claimNext(this.store, id)
    if (!claimed) return false
    const abort = new AbortController()
    const done = execute(this.config, this.store, claimed, { signal: abort.signal, onLog: this.onChange }).then((task) => {
      this.active = undefined
      if (task.status === 'failed') this.autoRun = false
      this.continueQueue()
      this.onChange()
    })
    this.active = { taskId: claimed.task.id, abort, done }
    this.onChange()
    return true
  }

  setAutoRun(on: boolean): void {
    this.autoRun = on
    this.continueQueue()
    this.onChange()
  }

  continueQueue(): void {
    if (this.autoRun && !this.isBusy()) this.start()
  }

  private isBusy = () => this.store.tasks().some((t) => t.status === 'running')

  stop(id: number): void {
    if (this.active?.taskId !== id) throw new UserError('This task was not started from the board, so stop it where it was started')
    this.active.abort.abort()
  }

  async approve(id: number): Promise<void> {
    await approve(this.store, id)
    this.onChange()
  }

  sendBack(id: number, note: string): void {
    sendBack(this.store, id, note)
    if (!this.isBusy()) this.start(id)
    this.onChange()
  }

  moveToTop(id: number): void {
    this.store.moveToTop(id)
    this.onChange()
  }

  async discard(id: number): Promise<void> {
    await discard(this.store, id)
    this.onChange()
  }

  async shutDown(): Promise<void> {
    this.autoRun = false
    this.active?.abort.abort()
    await this.active?.done
  }
}
