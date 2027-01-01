import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, test } from 'vitest'
import { Board } from '../src/board.ts'
import { type Config, parseConfig } from '../src/config.ts'
import { listRepos } from '../src/repos.ts'
import { approve, discard, runNext } from '../src/runner.ts'
import { Store } from '../src/store.ts'
import { createRepo, createSandbox, type Sandbox } from './helpers.ts'

let box: Sandbox
let store: Store
let config: Config
let folder: string
type Git = ReturnType<typeof createRepo>
let git: Record<'app' | 'api' | 'docs', Git>
const read = (...path: string[]) => readFileSync(join(folder, ...path), 'utf8')

beforeEach(() => {
  box = createSandbox()
  folder = join(box.dir, 'work', 'team')
  git = { app: createRepo(join(folder, 'app')), api: createRepo(join(folder, 'api')), docs: createRepo(join(folder, 'docs')) }
  git.api('checkout', '-q', '-b', 'dev')
  mkdirSync(join(folder, 'notes'))
  config = parseConfig(
    { repo: box.config.repo, claudeBin: box.config.claudeBin, review: false, repoFolders: [join(box.dir, 'work')], workspaces: [folder] },
    box.config.home,
  )
  store = new Store(config.home, config.repo)
})
afterEach(() => {
  store.close()
  box.remove()
})

async function inReview() {
  const { id } = store.addTask(folder, 'TWO-REPOS')
  const task = await runNext(config, store)
  expect([task?.status, store.latestRun(id)?.error]).toEqual(['review', null])
  return { id, worktree: store.latestRun(id)!.worktree! }
}

test('the folder is listed above its own repos', () => {
  expect(listRepos(config).map((r) => r.name)).toEqual(['repo', 'team, all 3 repos', 'team/api', 'team/app', 'team/docs'])
})

test('one task shows the changes of every repo it touched, and where each will land', async () => {
  const { id } = await inReview()
  const detail = (await new Board(config, store, () => {}).detail(id))!
  expect(detail.targets).toEqual([
    { name: 'api', branch: 'dev' },
    { name: 'app', branch: 'main' },
  ])
  expect(detail.task.filesChanged).toBe(2)
  expect(detail.diff).toContain('+++ b/api/a.txt')
  expect(detail.diff).toContain('+++ b/app/a.txt')
})

test('approving commits to the changed repos only, each on its own branch', async () => {
  const { id } = await inReview()
  await approve(store, id)
  expect([read('app', 'a.txt'), read('api', 'a.txt'), read('docs', 'a.txt')]).toEqual(['changed app\n', 'changed api\n', 'original\n'])
  expect(git.api('log', 'dev', '--format=%s')).toBe('fix: change api\nfirst\n')
  expect(git.api('log', 'main', '--format=%s')).toBe('first\n')
  expect(git.docs('log', '--format=%s')).toBe('first\n')
  expect(git.docs('branch', '--format=%(refname:short)')).toBe('main\n')
  const detail = (await new Board(config, store, () => {}).detail(id))!
  expect(detail.diff).toContain('+changed app')
  expect(detail.diff).toContain('+changed api')
})

test('a problem in one repo names it and leaves every repo unchanged', async () => {
  const { id } = await inReview()
  writeFileSync(join(folder, 'app', 'a.txt'), 'my unsaved work\n')
  await expect(approve(store, id)).rejects.toThrow(/^app: You have uncommitted edits/)
  expect(git.api('log', '--format=%s')).toBe('first\n')
  expect(store.task(id)?.status).toBe('review')
  git.app('checkout', 'a.txt')
  await approve(store, id)
  expect(store.task(id)?.status).toBe('done')
})

test('discarding removes the copies and branches in every repo', async () => {
  const { id, worktree } = await inReview()
  await discard(store, id)
  expect(existsSync(worktree)).toBe(false)
  for (const run of Object.values(git)) expect(run('branch', '--list', 'task-runner/*')).toBe('')
})

test('a missing workspace folder is reported', () => {
  expect(() => parseConfig({ repo: box.config.repo, workspaces: ['/nope'] }, box.dir)).toThrow('does not exist: /nope')
})
