import { mkdirSync, realpathSync } from 'node:fs'
import { join } from 'node:path'
import { runAgent } from './agent.ts'
import type { Config } from './config.ts'
import { commitLeftovers, createWorktree, headCommit } from './git.ts'
import type { Store, Task } from './store.ts'

export async function runNext(config: Config, store: Store, taskId?: number): Promise<Task | undefined> {
  const claimed = store.claim(taskId)
  if (!claimed) return undefined
  const { task, run } = claimed

  try {
    const worktrees = join(config.home, 'worktrees')
    const logs = join(config.home, 'logs')
    mkdirSync(worktrees, { recursive: true })
    mkdirSync(logs, { recursive: true })

    const name = `task-${task.id}-run-${run.id}`
    const worktree = join(realpathSync(worktrees), name)
    const logPath = join(logs, `${name}.ndjson`)
    const branch = `task-runner/${name}`
    const base = await headCommit(config.repo)
    await createWorktree(config.repo, worktree, branch, base)
    store.updateRun(run.id, { worktree, branch, base_commit: base, log_path: logPath })

    const agent = await runAgent(config, task, worktree, logPath, (pid) => store.updateRun(run.id, { pid }))
    store.updateRun(run.id, { cost_usd: agent.costUsd, session_id: agent.sessionId, result: agent.text })
    if (agent.ok) await commitLeftovers(worktree, task.title)
    store.finish(run, agent.ok ? 'review' : 'failed', { error: agent.ok ? null : agent.text })
  } catch (error) {
    store.finish(run, 'failed', { error: error instanceof Error ? error.message : String(error) })
  }
  return store.task(task.id)
}
