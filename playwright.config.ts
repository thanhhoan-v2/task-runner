import { defineConfig } from '@playwright/test'

export default defineConfig({
  testDir: 'e2e',
  use: { baseURL: 'http://localhost:4189', channel: 'chrome' },
  webServer: { command: 'pnpm build && node e2e/serve.ts', url: 'http://localhost:4189', timeout: 60_000 },
})
