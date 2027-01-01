import { loadConfig } from './config.ts'
import { messageOf } from './errors.ts'
import { diff } from './git.ts'
import { runNext } from './runner.ts'
import { Store } from './store.ts'

const USAGE = `Usage:
  pnpm start add "<title>" ["<details>"]   add a task for the default repo
  pnpm start list                          show all tasks
  pnpm start run [id]                      run the next task, or this one
  pnpm start show <id>                     show the result and diff

Use the web board to approve, send back or discard: pnpm board`

function parseId(value: string | undefined): number {
  const id = Number(value)
  if (!Number.isInteger(id) || id < 1) throw new Error(`Not a task ID: ${value}`)
  return id
}

async function main([command, ...args]: string[]): Promise<void> {
  if (!command || !['add', 'list', 'run', 'show'].includes(command)) {
    console.log(USAGE)
    return
  }
  const config = loadConfig()
  const store = new Store(config.home, config.repo)
  const show = async (id: number) => {
    const task = store.task(id)
    if (!task) throw new Error(`No task ${id}`)
    const run = store.latestRun(id)
    console.log(`#${task.id} [${task.status}] ${task.title}\nRepo: ${task.repo}`)
    if (!run) return
    if (run.cost_usd !== null) console.log(`Cost at API prices: $${run.cost_usd.toFixed(2)}`)
    if (run.branch) console.log(`Branch: ${run.branch}`)
    if (run.log_path) console.log(`Log: ${run.log_path}`)
    if (run.error) console.log(`\nError: ${run.error}`)
    else if (run.result) console.log(`\n${run.result}`)
    if (task.status === 'review' && run.base_commit && run.branch)
      console.log(`\n${(await diff(task.repo, run.base_commit, run.branch)) || 'No changes.'}`)
  }

  try {
    if (command === 'add') {
      const task = store.addTask(config.repo, args[0] ?? '', args[1])
      console.log(`Added #${task.id} ${task.title}`)
    } else if (command === 'list') {
      for (const t of store.tasks()) console.log(`#${t.id} [${t.status}] ${t.title}`)
    } else if (command === 'run') {
      const abort = new AbortController()
      process.once('SIGINT', () => abort.abort())
      process.once('SIGTERM', () => abort.abort())
      const task = await runNext(config, store, args[0] === undefined ? undefined : parseId(args[0]), { signal: abort.signal })
      if (!task) throw new Error(args[0] ? `Task ${args[0]} is not in todo` : 'Nothing to run')
      await show(task.id)
      if (task.status === 'failed') process.exitCode = 1
    } else {
      await show(parseId(args[0]))
    }
  } finally {
    store.close()
  }
}

main(process.argv.slice(2)).catch((error) => {
  console.error(messageOf(error))
  process.exitCode = 1
})
