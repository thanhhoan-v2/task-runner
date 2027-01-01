import { createReadStream, existsSync } from 'node:fs'
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http'
import { extname, join, normalize } from 'node:path'
import { Board } from './board.ts'
import { type Config, loadConfig } from './config.ts'
import { messageOf, UserError } from './errors.ts'
import { Store } from './store.ts'

const DIST = join(import.meta.dirname, '..', 'dist')
const TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript',
  '.css': 'text/css',
  '.woff2': 'font/woff2',
  '.svg': 'image/svg+xml',
}

const sendJson = (res: ServerResponse, status: number, body: unknown) => {
  res.writeHead(status, { 'content-type': 'application/json', 'cache-control': 'no-store' })
  res.end(JSON.stringify(body))
}

// Any website can send requests to localhost; only this board's own page may start agents or read diffs.
function isOwnPage(req: IncomingMessage, port: number): boolean {
  const hosts = [`localhost:${port}`, `127.0.0.1:${port}`]
  const { host, origin } = req.headers
  return hosts.includes(host ?? '') && (!origin || hosts.some((h) => origin === `http://${h}`))
}

async function readBody(req: IncomingMessage): Promise<Record<string, unknown>> {
  if (!req.headers['content-type']?.startsWith('application/json')) throw new UserError('Send JSON')
  let text = ''
  for await (const chunk of req) {
    text += chunk
    if (text.length > 1_000_000) throw new UserError('That text is too long')
  }
  try {
    const body: unknown = JSON.parse(text || '{}')
    if (typeof body === 'object' && body !== null) return body as Record<string, unknown>
  } catch {}
  throw new UserError('Send a JSON object')
}

const textField = (body: Record<string, unknown>, key: string) => (typeof body[key] === 'string' ? body[key] : '')

function serveFile(res: ServerResponse, pathname: string): void {
  const requested = normalize(join(DIST, pathname === '/' ? 'index.html' : pathname))
  if (!requested.startsWith(DIST) || !existsSync(requested)) {
    res.writeHead(404).end(pathname === '/' ? 'The page is not built yet. Run: pnpm build' : 'Not found')
    return
  }
  res.writeHead(200, { 'content-type': TYPES[extname(requested)] ?? 'application/octet-stream' })
  createReadStream(requested).pipe(res)
}

export async function startServer(config: Config, port: number): Promise<{ server: Server; close: () => Promise<void> }> {
  const store = new Store(config.home, config.repo)
  const listeners = new Set<ServerResponse>()
  let pending: NodeJS.Timeout | undefined
  const notify = () => {
    pending ??= setTimeout(() => {
      pending = undefined
      for (const res of listeners) res.write('data: change\n\n')
    }, 250)
  }
  const board = new Board(config, store, notify)

  let seen = store.externalVersion()
  const watcher = setInterval(() => {
    const version = store.externalVersion()
    if (version === seen) return
    seen = version
    board.continueQueue()
    notify()
  }, 1000)

  async function api(req: IncomingMessage, res: ServerResponse, path: string): Promise<void> {
    if (req.method === 'GET') {
      if (path === '/api/state') return sendJson(res, 200, await board.state())
      if (path === '/api/repos') return sendJson(res, 200, board.repos())
      if (path === '/api/events') {
        res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-store' })
        res.write('data: change\n\n')
        listeners.add(res)
        req.on('close', () => listeners.delete(res))
        return
      }
      const detail = path.match(/^\/api\/tasks\/(\d+)$/)
      const found = detail && (await board.detail(Number(detail[1])))
      return found ? sendJson(res, 200, found) : sendJson(res, 404, { error: 'Not found' })
    }
    if (req.method !== 'POST') return sendJson(res, 405, { error: 'Method not allowed' })

    const body = await readBody(req)
    if (path === '/api/tasks')
      return sendJson(res, 201, board.add(textField(body, 'repo'), textField(body, 'title'), textField(body, 'details')))
    if (path === '/api/auto-run') {
      board.setAutoRun(body.on === true)
      return sendJson(res, 200, {})
    }
    const lesson = path.match(/^\/api\/lessons\/(\d+)\/(keep|dismiss|enforce)$/)
    if (lesson) {
      const id = Number(lesson[1])
      if (lesson[2] === 'keep') board.keepLesson(id, textField(body, 'text'))
      else if (lesson[2] === 'dismiss') board.dismissLesson(id)
      else board.enforceLesson(id)
      return sendJson(res, 200, {})
    }
    const match = path.match(/^\/api\/tasks\/(\d+)\/(start|stop|approve|send-back|top|edit|discard)$/)
    if (!match) return sendJson(res, 404, { error: 'Not found' })
    const id = Number(match[1])
    switch (match[2]) {
      case 'start':
        if (!board.start(id)) throw new UserError(`Task ${id} is not waiting to start`)
        break
      case 'stop':
        board.stop(id)
        break
      case 'approve':
        await board.approve(id)
        break
      case 'send-back':
        board.sendBack(id, textField(body, 'note'), textField(body, 'lesson'))
        break
      case 'top':
        board.moveToTop(id)
        break
      case 'edit':
        board.edit(id, textField(body, 'title'), textField(body, 'details'))
        break
      case 'discard':
        await board.discard(id)
    }
    sendJson(res, 200, {})
  }

  const server = createServer((req, res) => {
    const address = server.address()
    const actualPort = typeof address === 'object' && address ? address.port : port
    if (!isOwnPage(req, actualPort)) return sendJson(res, 403, { error: 'Requests from other sites are not allowed' })
    const { pathname } = new URL(req.url ?? '/', 'http://localhost')
    if (!pathname.startsWith('/api/')) return serveFile(res, pathname)
    api(req, res, pathname).catch((error) => {
      if (!(error instanceof UserError)) console.error(error)
      sendJson(res, error instanceof UserError ? 409 : 500, { error: messageOf(error) })
    })
  })

  await new Promise<void>((resolve, reject) => {
    server.once('error', reject)
    server.listen(port, '127.0.0.1', resolve)
  })

  const close = async () => {
    clearInterval(watcher)
    await board.shutDown()
    clearTimeout(pending)
    for (const res of listeners) res.end()
    server.closeAllConnections()
    await new Promise((resolve) => server.close(resolve))
    store.close()
  }
  return { server, close }
}

if (import.meta.main) {
  const port = Number(process.env.TASK_RUNNER_PORT ?? 4180)
  try {
    const config = loadConfig()
    const { close } = await startServer(config, port)
    console.log(`Task board\nhttp://localhost:${port}\nPress Ctrl+C to stop`)
    const quit = () => void close().then(() => process.exit(0))
    process.once('SIGINT', quit)
    process.once('SIGTERM', quit)
    process.once('SIGHUP', quit)
  } catch (error) {
    console.error(messageOf(error))
    process.exitCode = 1
  }
}
