import { startServer } from '../src/server.ts'
import { createSandbox } from '../test/helpers.ts'

const box = createSandbox()
await startServer(box.config, 4189)
process.on('SIGTERM', () => {
  box.remove()
  process.exit(0)
})
