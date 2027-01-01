import { request } from 'node:http'
import type { AddressInfo } from 'node:net'
import { afterEach, beforeEach, expect, test } from 'vitest'
import { startServer } from '../src/server.ts'
import { createSandbox, type Sandbox } from './helpers.ts'

let box: Sandbox
let close: () => Promise<void>
let port: number

beforeEach(async () => {
  box = createSandbox()
  const started = await startServer(box.config, 0)
  close = started.close
  port = (started.server.address() as AddressInfo).port
})
afterEach(async () => {
  await close()
  box.remove()
})

function send(method: string, path: string, headers: Record<string, string> = {}, body = ''): Promise<{ status: number; body: any }> {
  return new Promise((resolve, reject) => {
    const req = request({ host: '127.0.0.1', port, method, path, headers: { host: `localhost:${port}`, ...headers } }, (res) => {
      let text = ''
      res.on('data', (c) => (text += c))
      res.on('end', () => resolve({ status: res.statusCode!, body: JSON.parse(text) }))
    })
    req.on('error', reject)
    req.end(body)
  })
}
const json = { 'content-type': 'application/json' }

test('a task added from the board shows up in its state', async () => {
  expect((await send('POST', '/api/tasks', json, JSON.stringify({ repo: box.config.repo, title: 'hello' }))).status).toBe(201)
  expect((await send('GET', '/api/state')).body).toMatchObject({ tasks: [{ title: 'hello', status: 'todo', repo: box.config.repo }] })
})

test('other websites cannot add tasks or read the board', async () => {
  const other = { ...json, origin: 'https://evil.example' }
  expect((await send('POST', '/api/tasks', other, JSON.stringify({ repo: box.config.repo, title: 'x' }))).status).toBe(403)
  expect((await send('GET', '/api/state', { host: 'evil.example' })).status).toBe(403)
  expect((await send('POST', '/api/tasks', { 'content-type': 'text/plain' }, JSON.stringify({ repo: box.config.repo, title: 'x' }))).status).toBe(409)
  expect((await send('GET', '/api/state')).body.tasks).toEqual([])
})

test('bad requests get a readable error', async () => {
  expect(await send('POST', '/api/tasks', json, JSON.stringify({ repo: box.config.repo, title: ' ' }))).toEqual({ status: 409, body: { error: 'A task needs a title' } })
  expect((await send('POST', '/api/tasks', json, 'nope')).body.error).toBe('Send a JSON object')
  expect((await send('POST', '/api/tasks/99/approve', json)).body.error).toBe('No task 99')
  expect((await send('GET', '/api/tasks/99')).status).toBe(404)
})
