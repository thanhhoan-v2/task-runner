import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { Board } from '../src/board.ts'
import { parseLog } from '../src/log.ts'
import { approve, discard, runNext, sendBack } from '../src/runner.ts'
import { Store } from '../src/store.ts'
import { createSandbox, type Sandbox } from './helpers.ts'

let box: Sandbox
let store: Store
const inRepo = (name: string) => join(box.config.repo, name)
const read = (name: string) => readFileSync(inRepo(name), 'utf8')

beforeEach(() => {
  box = createSandbox()
  store = new Store(box.config.home, box.config.repo)
})
afterEach(() => {
  store.close()
  box.remove()
})

async function inReview(title = 'COMMIT') {
  const { id } = store.addTask(box.config.repo, title)
  expect((await runNext(box.config, store, id))?.status).toBe('review')
  return id
}

test('approving adds one commit, updates the files and removes the worktree and branch', async () => {
  const id = await inReview()
  const { worktree } = store.latestRun(id)!
  await approve(store, id)
  expect(box.git('log', '--format=%s')).toBe('fix: change a\nfirst\n')
  expect(read('a.txt')).toBe('changed\n')
  expect(store.task(id)?.status).toBe('done')
  expect(store.latestRun(id)?.checkouts).toMatchObject([{ merged: box.git('rev-parse', 'HEAD').trim() }])
  expect(existsSync(worktree!)).toBe(false)
  expect(box.git('branch', '--format=%(refname:short)')).toBe('main\n')
})

test('approving leaves unrelated staged, unstaged and untracked work alone', async () => {
  const id = await inReview()
  box.git('rm', '-q', '--cached', 'b.txt')
  writeFileSync(inRepo('mine.txt'), 'mine\n')
  const before = box.git('status', '--porcelain')
  await approve(store, id)
  expect(box.git('status', '--porcelain')).toBe(before)
  expect(box.git('show', '--format=', '--name-only', 'HEAD')).toBe('a.txt\n')
})

test('approving is refused when the same file has uncommitted edits, and nothing changes', async () => {
  const id = await inReview()
  writeFileSync(inRepo('a.txt'), 'my unsaved work\n')
  await expect(approve(store, id)).rejects.toThrow(/uncommitted edits[^]*a\.txt/)
  expect(read('a.txt')).toBe('my unsaved work\n')
  expect(box.git('log', '--format=%s')).toBe('first\n')
  expect(store.task(id)?.status).toBe('review')
})

test('approving is refused when an untracked file would be overwritten', async () => {
  const id = await inReview('LEFTOVER')
  writeFileSync(inRepo('new.txt'), 'mine\n')
  await expect(approve(store, id)).rejects.toThrow(/new\.txt/)
  expect(read('new.txt')).toBe('mine\n')
})

test('a conflict with newer commits names the file and keeps the task in review', async () => {
  const id = await inReview()
  writeFileSync(inRepo('a.txt'), 'newer\n')
  box.git('commit', '-qam', 'newer')
  await expect(approve(store, id)).rejects.toThrow('Conflicts with newer commits in: a.txt')
  expect(read('a.txt')).toBe('newer\n')
  expect(store.task(id)?.status).toBe('review')
})

test('approving on top of newer commits keeps both changes', async () => {
  const id = await inReview()
  writeFileSync(inRepo('b.txt'), 'newer\n')
  box.git('commit', '-qam', 'newer')
  await approve(store, id)
  expect([read('a.txt'), read('b.txt')]).toEqual(['changed\n', 'newer\n'])
  expect(box.git('log', '--format=%s')).toBe('fix: change a\nnewer\nfirst\n')
})

test('a task without changes is marked done without a commit', async () => {
  const id = await inReview('NO-CHANGE')
  await approve(store, id)
  expect(store.task(id)?.status).toBe('done')
  expect(box.git('log', '--format=%s')).toBe('first\n')
})

test('sending back gives the note to the same agent in the same worktree, and approval squashes both rounds', async () => {
  const id = await inReview()
  const first = store.latestRun(id)!
  sendBack(store, id, 'use fewer words')
  expect((await runNext(box.config, store))?.status).toBe('review')
  const second = store.latestRun(id)!
  expect(second).toMatchObject({ session_id: first.session_id, worktree: first.worktree, result: 'resumed with: use fewer words' })
  const { tasks } = await new Board(box.config, store, () => {}).state()
  expect(tasks[0]?.costUsd).toBe(0.2)
  await approve(store, id)
  expect(read('a.txt')).toBe('changed\nnote: use fewer words\n')
  expect(box.git('log', '-1', '--format=%B').trim()).toBe('fix: change a\n\n- fix: follow the note')
})

test('sending back from review needs a note', async () => {
  const id = await inReview()
  expect(() => sendBack(store, id, ' ')).toThrow('Say what should change')
})

test('discarding removes the task with its worktree and branch', async () => {
  const id = await inReview()
  const { worktree } = store.latestRun(id)!
  await discard(store, id)
  expect(store.task(id)).toBeUndefined()
  expect(existsSync(worktree!)).toBe(false)
  expect(box.git('branch', '--format=%(refname:short)')).toBe('main\n')
})

test('a task left running by a dead runner becomes failed and can be resumed', async () => {
  const id = await inReview('NO-CHANGE')
  sendBack(store, id, 'again')
  const { run } = store.claim('999999 Thu Jan  1 00:00:00 1970', id)!
  new Board(box.config, store, () => {})
  expect(store.task(id)?.status).toBe('failed')
  expect(store.latestRun(id)).toMatchObject({ id: run.id, error: expect.stringContaining('Interrupted') })
  sendBack(store, id, '')
  expect((await runNext(box.config, store))?.status).toBe('review')
})

test('stopping a task ends the agent and marks it failed', async () => {
  const board = new Board(box.config, store, () => {})
  const { id } = store.addTask(box.config.repo, 'HANG')
  board.start(id)
  await vi.waitFor(() => expect(store.latestRun(id)?.session_id).toBeTruthy(), 5000)
  await vi.waitFor(async () =>
    expect((await board.state()).tasks[0]?.activity).toBe('pnpm typecheck'),
  )
  const { pid } = store.latestRun(id)!
  board.stop(id)
  await vi.waitFor(() => expect(store.task(id)?.status).toBe('failed'), 5000)
  expect(store.latestRun(id)?.error).toBe('Stopped')
  expect(() => process.kill(pid!, 0)).toThrow()
})

test('running the whole list continues after success and pauses after a failure', async () => {
  const board = new Board(box.config, store, () => {})
  const ids = ['NO-CHANGE', 'REPORT-ERROR', 'NO-CHANGE'].map((t) => store.addTask(box.config.repo, t).id)
  board.setAutoRun(true)
  await vi.waitFor(() => expect(store.task(ids[1]!)?.status).toBe('failed'), 5000)
  expect(ids.map((id) => store.task(id)?.status)).toEqual(['review', 'failed', 'todo'])
  await vi.waitFor(async () => expect((await board.state()).autoRun).toBe(false))
})

test('a database from the first version is upgraded with its tasks', () => {
  const home = join(box.dir, 'old')
  mkdirSync(home)
  const old = new DatabaseSync(join(home, 'tasks.db'))
  old.exec(`CREATE TABLE tasks (id INTEGER PRIMARY KEY AUTOINCREMENT, title TEXT NOT NULL, details TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'todo', created_at TEXT NOT NULL);
    CREATE TABLE runs (id INTEGER PRIMARY KEY AUTOINCREMENT, task_id INTEGER NOT NULL, pid INTEGER, branch TEXT, base_commit TEXT,
    worktree TEXT, log_path TEXT, session_id TEXT, cost_usd REAL, result TEXT, error TEXT, started_at TEXT NOT NULL, finished_at TEXT);
    INSERT INTO tasks (title, details, created_at) VALUES ('old task', '', 'x');
    INSERT INTO runs (task_id, branch, base_commit, worktree, started_at) VALUES (1, 'task-runner/x', 'abc', '/w', 'x')`)
  old.close()
  new Store(home, '/old/repo').close()
  const upgraded = new Store(home, '/old/repo')
  expect(upgraded.tasks()).toMatchObject([{ title: 'old task', note: null, repo: '/old/repo' }])
  expect(upgraded.latestRun(1)?.checkouts).toEqual([
    { repo: '/old/repo', path: '/w', branch: 'task-runner/x', base: 'abc', merged: null },
  ])
  upgraded.addLesson(upgraded.task(1)!, 'works after the upgrade')
  expect(upgraded.lessonsFor('/old/repo')).toMatchObject([{ text: 'works after the upgrade' }])
  upgraded.close()
})

test('cards say how many files a finished task changed, also after another round', async () => {
  const board = new Board(box.config, store, () => {})
  const changed = await inReview('LEFTOVER')
  const unchanged = await inReview('NO-CHANGE')
  const count = async (id: number) => (await board.state()).tasks.find((t) => t.id === id)?.filesChanged
  expect([await count(changed), await count(unchanged)]).toEqual([1, 0])
  sendBack(store, unchanged, 'the plans page')
  await runNext(box.config, store)
  expect(await count(unchanged)).toBe(1)
})

test('long output keeps its exit code and its end, where the reason is', () => {
  const raw = [
    JSON.stringify({ type: 'assistant', message: { content: [{ type: 'tool_use', id: 'a', name: 'Bash', input: { command: 'pnpm test' } }] } }),
    JSON.stringify({ type: 'user', message: { content: [{ type: 'tool_result', tool_use_id: 'a', is_error: true, content: `Exit code 1\n${'passing\n'.repeat(1000)}1 test failed` }] } }),
  ].join('\n')
  expect(parseLog(raw)).toMatchObject([{ problem: { output: expect.stringMatching(/^Exit code 1\n\.\.\.\n[^]{1,2000}1 test failed$/) } }])
})

test('the log names each step in plain words and marks the ones that were refused or failed', () => {
  const line = (type: string, content: unknown[]) => JSON.stringify({ type, message: { content } })
  const use = (id: string, name: string, input: object) => ({ type: 'tool_use', id, name, input })
  const refusal = 'Permission to use Bash has been denied. IMPORTANT: You *may* attempt to use other tools'
  const raw = [
    JSON.stringify({ type: 'system', subtype: 'init', cwd: '/w/task-1' }),
    line('assistant', [
      { type: 'text', text: 'Looking' },
      use('a', 'Bash', { command: 'cd /w/task-1 && cat /w/task-1/src/a.ts', description: 'Read the page' }),
      use('b', 'Read', { file_path: '/w/task-1/src/b.ts' }),
      use('c', 'Bash', { command: 'pnpm test' }),
      use('d', 'Read', { file_path: '/elsewhere/deep/notes/style.md' }),
    ]),
    line('user', [
      { type: 'tool_result', tool_use_id: 'a', is_error: true, content: refusal },
      { type: 'tool_result', tool_use_id: 'b', content: 'fine' },
      { type: 'tool_result', tool_use_id: 'c', is_error: true, content: 'Exit code 1\n/w/task-1/src/b.ts is wrong' },
    ]),
    '{"type":"assis',
  ].join('\n')
  expect(parseLog(raw)).toEqual([
    { kind: 'text', text: 'Looking' },
    { kind: 'tool', tool: 'Bash', title: 'Read the page', command: 'cat src/a.ts', problem: { kind: 'refused', output: 'Permission to use Bash has been denied.' } },
    { kind: 'tool', tool: 'Read', title: 'src/b.ts', command: null, problem: null },
    { kind: 'tool', tool: 'Bash', title: 'pnpm test', command: 'pnpm test', problem: { kind: 'failed', output: 'Exit code 1\nsrc/b.ts is wrong' } },
    { kind: 'tool', tool: 'Read', title: 'notes/style.md', command: null, problem: null },
  ])
})
