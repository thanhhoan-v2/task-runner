import { join } from 'node:path'
import { startServer } from '../src/server.ts'
import { createRepo, createSandbox } from '../test/helpers.ts'

const box = createSandbox()
const work = join(box.dir, 'work')
createRepo(join(work, 'team', 'app'))
createRepo(join(work, 'team', 'api'))
await startServer({ ...box.config, review: true, repoFolders: [work], workspaces: [join(work, 'team')] }, 4189)
process.on('SIGTERM', () => {
  box.remove()
  process.exit(0)
})
