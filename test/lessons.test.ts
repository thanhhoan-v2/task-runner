import { mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { Board } from '../src/board.ts'
import type { Config } from '../src/config.ts'
import { discard, runNext, sendBack } from '../src/runner.ts'
import { Store } from '../src/store.ts'
import { createRepo, createSandbox, type Sandbox } from './helpers.ts'

let box: Sandbox
let store: Store
let board: Board
let config: Config
let other: string

beforeEach(() => {
  box = createSandbox()
  other = join(box.dir, 'other')
  createRepo(other)
  config = { ...box.config, repos: new Map([[other, { setup: null, allowedCommands: [] }]]) }
  store = new Store(config.home, config.repo)
  board = new Board(config, store, () => {})
})
afterEach(async () => {
  await board.shutDown()
  store.close()
  box.remove()
})

async function finished(title: string, repo = config.repo) {
  const { id } = store.addTask(repo, title)
  expect((await runNext(config, store, id))?.status).toBe('review')
  return id
}

async function roleSeenIn(repo: string) {
  return store.latestRun(await finished('SHOW-ROLE', repo))!.result
}

async function approvedAfter(note: string, title = 'COMMIT') {
  const id = await finished(title)
  sendBack(store, id, note)
  await runNext(config, store, id)
  await board.approve(id)
  return id
}

const lessons = async () => (await board.state()).lessons
const proposal = () => vi.waitFor(async () => expect(await lessons()).toMatchObject([{ text: 'Keep notes short', status: 'proposed' }]), 5000)

test('a lesson saved with a note reaches later tasks in that repo and no other repo', async () => {
  const id = await finished('COMMIT')
  sendBack(store, id, 'shorter please', 'Use short sentences')
  await runNext(config, store, id)
  expect(await roleSeenIn(config.repo)).toContain('- Use short sentences')
  expect(await roleSeenIn(other)).not.toContain('Use short sentences')
})

test('a lesson from a folder of repos reaches later tasks for that folder', async () => {
  const folder = join(box.dir, 'team')
  mkdirSync(folder)
  createRepo(join(folder, 'app'))
  createRepo(join(folder, 'api'))
  const id = await finished('TWO-REPOS', folder)
  sendBack(store, id, 'x', 'Change api first')
  expect(await roleSeenIn(folder)).toContain('- Change api first')
  expect(await roleSeenIn(config.repo)).not.toContain('Change api first')
})

test('approving after a correction proposes a lesson, which agents only get once it is kept', async () => {
  await approvedAfter('always be brief')
  await proposal()
  expect(await roleSeenIn(config.repo)).not.toContain('Keep notes short')
  board.keepLesson((await lessons())[0]!.id, 'Keep notes very short')
  expect(await roleSeenIn(config.repo)).toContain('- Keep notes very short')
})

test('a dismissed lesson reaches nobody and is not proposed again', async () => {
  await approvedAfter('always be brief')
  await proposal()
  board.dismissLesson((await lessons())[0]!.id)
  const again = await approvedAfter('always be brief')
  await vi.waitFor(() => expect(store.latestRun(again)?.extra_cost_usd).toBe(0.01), 5000)
  expect(await lessons()).toEqual([])
  expect(await roleSeenIn(config.repo)).not.toContain('Keep notes short')
})

test('approving without corrections, or with a one-off one, proposes nothing', async () => {
  await board.approve(await finished('LEFTOVER'))
  const oneOff = await approvedAfter('rename this button')
  await vi.waitFor(() => expect(store.latestRun(oneOff)?.extra_cost_usd).toBe(0.01), 5000)
  expect(await lessons()).toEqual([])
})

test('a failing lesson call leaves the task approved', async () => {
  const log = vi.spyOn(console, 'error').mockImplementation(() => {})
  const id = await approvedAfter('always be brief', 'COMMIT UNTEACHABLE')
  await vi.waitFor(() => expect(log).toHaveBeenCalledWith(expect.stringContaining(`No lessons from task ${id}`)), 5000)
  expect(store.task(id)?.status).toBe('done')
  expect(box.git('log', '-1', '--format=%s')).toBe('fix: change a\n')
  log.mockRestore()
})

test('lessons outlive a discarded task', async () => {
  const id = await finished('COMMIT')
  sendBack(store, id, 'x', 'Use short sentences')
  await discard(store, id)
  expect(await roleSeenIn(config.repo)).toContain('- Use short sentences')
})

test('editing a lesson into the text of another leaves one', async () => {
  const task = store.addTask(config.repo, 'x')
  store.addLesson(task, 'one')
  store.addLesson(task, 'two')
  board.keepLesson((await lessons())[1]!.id, 'one')
  expect((await lessons()).map((l) => l.text)).toEqual(['one'])
})

test('a second agent checks the work, and its concerns name the broken lesson', async () => {
  config = { ...config, review: true }
  store.addLesson(store.addTask(other, 'elsewhere'), 'not for this repo')
  const first = await finished('COMMIT')
  expect(store.latestRun(first)?.review).toEqual({ findings: [] })
  store.addLesson(store.task(first)!, 'Keep headings')
  const lesson = store.lessonsFor(config.repo)[0]!
  const id = await finished('LEFTOVER FLAWED')
  expect(store.latestRun(id)?.review).toEqual({ findings: [{ text: 'a.txt lost its heading', lesson: lesson.id }] })
  expect(store.lesson(lesson.id).broken).toBe(1)
  expect((await board.state()).tasks.find((t) => t.id === id)).toMatchObject({ concerns: 1, costUsd: 0.13 })
})

test('work that cannot be checked still waits for review, with the reason', async () => {
  config = { ...config, review: true }
  const id = await finished('COMMIT UNCHECKABLE')
  expect(store.latestRun(id)?.review).toEqual({ error: expect.stringContaining('code 3') })
})

test('work without changes is not checked', async () => {
  config = { ...config, review: true }
  expect(store.latestRun(await finished('NO-CHANGE'))?.review).toBeNull()
})

test('stopping during the check keeps the finished work', async () => {
  const checking = new Board({ ...config, review: true }, store, () => {})
  const { id } = store.addTask(config.repo, 'COMMIT LONG-CHECK')
  checking.start(id)
  await vi.waitFor(async () => expect((await checking.state()).tasks[0]).toMatchObject({ status: 'running', checking: true }), 5000)
  checking.stop(id)
  await vi.waitFor(() => expect(store.task(id)?.status).toBe('review'), 5000)
  expect(store.latestRun(id)?.review).toEqual({ error: 'You skipped the check' })
  await checking.approve(id)
  expect(store.task(id)?.status).toBe('done')
})

test('turning a lesson into a check adds a task for its repo', async () => {
  store.addLesson(store.addTask(other, 'x'), 'Keep headings')
  board.enforceLesson((await lessons())[0]!.id)
  expect(store.tasks().at(-1)).toMatchObject({ repo: other, status: 'todo', details: expect.stringContaining('Keep headings') })
  const [lesson] = await lessons()
  expect(() => board.enforceLesson(lesson!.id)).toThrow('already on the board')
})

test('a task can be edited until it starts', async () => {
  const { id } = store.addTask(config.repo, 'NO-CHANGE')
  board.edit(id, 'NO-CHANGE better', 'more')
  expect(store.task(id)).toMatchObject({ title: 'NO-CHANGE better', details: 'more' })
  await runNext(config, store, id)
  expect(() => board.edit(id, 'x', '')).toThrow('has not started')
  sendBack(store, id, 'again')
  expect(() => board.edit(id, 'x', '')).toThrow('has not started')
})
