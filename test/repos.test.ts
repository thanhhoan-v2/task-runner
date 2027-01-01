import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, test } from 'vitest'
import { Board } from '../src/board.ts'
import { type Config, parseConfig } from '../src/config.ts'
import { listRepos } from '../src/repos.ts'
import { approve, runNext } from '../src/runner.ts'
import { Store } from '../src/store.ts'
import { createRepo, createSandbox, type Sandbox } from './helpers.ts'

let box: Sandbox
let store: Store
let other: string

const configWith = (repos: object): Config =>
  parseConfig({ repo: box.config.repo, claudeBin: box.config.claudeBin, repoFolders: [join(box.dir, 'work')], repos }, box.config.home)

beforeEach(() => {
  box = createSandbox()
  other = join(box.dir, 'work', 'team', 'app')
  createRepo(other)
  store = new Store(box.config.home, box.config.repo)
})
afterEach(() => {
  store.close()
  box.remove()
})

test('repos are found in nested folders with their branch, and dependencies, plain folders and worktrees are skipped', () => {
  const git = createRepo(join(box.dir, 'work', 'tool'))
  git('checkout', '-q', '-b', 'feat/x')
  git('worktree', 'add', '-q', join(box.dir, 'work', 'tool-copy'))
  createRepo(join(box.dir, 'work', 'node_modules', 'dep'))
  mkdirSync(join(box.dir, 'work', 'notes'))
  expect(listRepos(configWith({}))).toMatchObject([
    { name: 'repo', group: 'Other', branch: 'main' },
    { name: 'team/app', group: 'work', branch: 'main', path: other },
    { name: 'tool', group: 'work', branch: 'feat/x' },
  ])
})

test('a task runs and lands in its own repo only', async () => {
  const { id } = store.addTask(other, 'COMMIT')
  expect((await runNext(configWith({}), store))?.status).toBe('review')
  await approve(store, id)
  expect(readFileSync(join(other, 'a.txt'), 'utf8')).toBe('changed\n')
  expect(readFileSync(join(box.config.repo, 'a.txt'), 'utf8')).toBe('original\n')
  expect(box.git('log', '--format=%s')).toBe('first\n')
})

test('setup runs in the new worktree before the agent, and its ignored files do not block approval', async () => {
  writeFileSync(join(other, '.git', 'info', 'exclude'), 'deps\n')
  const { id } = store.addTask(other, 'COMMIT')
  await runNext(configWith({ [other]: { setup: 'mkdir deps && touch deps/ready' } }), store)
  const { worktree } = store.latestRun(id)!
  expect(existsSync(join(worktree!, 'deps', 'ready'))).toBe(true)
  await approve(store, id)
  expect(existsSync(worktree!)).toBe(false)
})

test('a failing setup fails the task with its output and does not start the agent', async () => {
  const { id } = store.addTask(other, 'COMMIT')
  const task = await runNext(configWith({ [other]: { setup: 'echo no network >&2; exit 3' } }), store)
  expect(task?.status).toBe('failed')
  expect(store.latestRun(id)).toMatchObject({ error: expect.stringMatching(/Setup failed[^]*no network/), pid: null })
})

test('only repos from the list are accepted', () => {
  const board = new Board(configWith({}), store, () => {})
  expect(() => board.add('/etc', 'x', '')).toThrow('Choose a repo')
  expect(board.add(other, 'x', '').repo).toBe(other)
})
