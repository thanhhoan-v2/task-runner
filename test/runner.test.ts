import { execFileSync } from 'node:child_process'
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, test } from 'vitest'
import { type Config, parseConfig } from '../src/config.ts'
import { diff } from '../src/git.ts'
import { runNext } from '../src/runner.ts'
import { Store } from '../src/store.ts'

const FAKE_CLAUDE = join(import.meta.dirname, 'fake-claude.mjs')

let dir: string
let config: Config
let store: Store
const git = (...args: string[]) => execFileSync('git', args, { cwd: config.repo, encoding: 'utf8' })

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'task-runner-'))
  const repo = join(dir, 'repo')
  mkdirSync(repo)
  execFileSync('git', ['init', '-q', '-b', 'main'], { cwd: repo })
  chmodSync(FAKE_CLAUDE, 0o755)
  config = parseConfig({ repo, claudeBin: FAKE_CLAUDE }, join(dir, 'home'))
  git('config', 'user.name', 'Test')
  git('config', 'user.email', 'test@example.com')
  writeFileSync(join(repo, 'a.txt'), 'original\n')
  git('add', '-A')
  git('commit', '-qm', 'first')
  store = new Store(config.home)
})

afterEach(() => {
  store.close()
  rmSync(dir, { recursive: true, force: true })
})

async function runTask(title: string) {
  const { id } = store.addTask(title)
  const task = await runNext(config, store)
  const run = store.latestRun(id)!
  return { task: task!, run, changes: run.branch ? await diff(config.repo, run.base_commit!, run.branch) : '' }
}

test('a finished task waits in review with its diff, cost, session and log', async () => {
  const { task, run, changes } = await runTask('COMMIT')
  expect(task.status).toBe('review')
  expect(changes).toContain('-original\n+changed')
  expect(run).toMatchObject({ cost_usd: 0.12, session_id: 'session-1', result: 'did it', error: null })
  expect(run.finished_at).not.toBeNull()
  expect(readFileSync(run.log_path!, 'utf8')).toContain('"subtype":"init"')
})

test('the main checkout and branch stay untouched, including uncommitted edits', async () => {
  writeFileSync(join(config.repo, 'a.txt'), 'my unsaved work\n')
  const head = git('rev-parse', 'HEAD')
  await runTask('COMMIT')
  expect(git('rev-parse', 'HEAD')).toBe(head)
  expect(readFileSync(join(config.repo, 'a.txt'), 'utf8')).toBe('my unsaved work\n')
})

test('files the agent forgot to commit still appear in the diff', async () => {
  const { task, changes } = await runTask('LEFTOVER')
  expect(task.status).toBe('review')
  expect(changes).toContain('new.txt')
})

test('a task that needed no change goes to review with an empty diff', async () => {
  const { task, run, changes } = await runTask('NO-CHANGE')
  expect(task.status).toBe('review')
  expect(run.result).toBe('nothing to do')
  expect(changes).toBe('')
})

test('an error reported by the agent fails the task and keeps the cost', async () => {
  const { task, run } = await runTask('REPORT-ERROR')
  expect(task.status).toBe('failed')
  expect(run).toMatchObject({ error: 'over budget', cost_usd: 0.12 })
})

test('a crash without a result fails the task with the exit code and stderr', async () => {
  const { task, run } = await runTask('CRASH')
  expect(task.status).toBe('failed')
  expect(run.error).toMatch(/code 7.*boom/)
})

test('a missing claude command fails the task instead of leaving it running', async () => {
  config = { ...config, claudeBin: join(dir, 'nope') }
  const { task, run } = await runTask('COMMIT')
  expect(task.status).toBe('failed')
  expect(run.error).toContain('ENOENT')
})

test('only one task runs at a time', async () => {
  store.addTask('SLOW')
  const second = store.addTask('COMMIT')
  const first = runNext(config, store)
  await expect(runNext(config, store)).rejects.toThrow('already running')
  expect(store.task(second.id)?.status).toBe('todo')
  expect((await first)?.status).toBe('review')
  expect((await runNext(config, store))?.id).toBe(second.id)
})

test('tasks run in order, a chosen task can jump ahead, and an empty list runs nothing', async () => {
  const [a, b] = [store.addTask('NO-CHANGE'), store.addTask('NO-CHANGE')]
  expect((await runNext(config, store, b.id))?.id).toBe(b.id)
  expect((await runNext(config, store))?.id).toBe(a.id)
  expect(await runNext(config, store)).toBeUndefined()
  expect(await runNext(config, store, a.id)).toBeUndefined()
})

test('bad config is rejected with the field name', () => {
  expect(() => parseConfig({ repo: '/does/not/exist' }, dir)).toThrow('"repo"')
  expect(() => parseConfig({ repo: config.repo, maxBudgetUsd: 0 }, dir)).toThrow('"maxBudgetUsd"')
  expect(() => parseConfig({ repo: config.repo, allowedCommands: 'ls' }, dir)).toThrow('"allowedCommands"')
})

test('a task needs a title', () => {
  expect(() => store.addTask('  ')).toThrow('title')
})
