import { execFileSync } from 'node:child_process'
import { chmodSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { type Config, parseConfig } from '../src/config.ts'

const FAKE_CLAUDE = join(import.meta.dirname, 'fake-claude.mjs')

export type Sandbox = { dir: string; config: Config; git: (...args: string[]) => string; remove: () => void }

export function createRepo(repo: string): (...args: string[]) => string {
  mkdirSync(repo, { recursive: true })
  const git = (...args: string[]) => execFileSync('git', args, { cwd: repo, encoding: 'utf8' })
  git('init', '-q', '-b', 'main')
  git('config', 'user.name', 'Test')
  git('config', 'user.email', 'test@example.com')
  writeFileSync(join(repo, 'a.txt'), 'original\n')
  writeFileSync(join(repo, 'b.txt'), 'other\n')
  git('add', '-A')
  git('commit', '-qm', 'first')
  return git
}

export function createSandbox(): Sandbox {
  const dir = mkdtempSync(join(tmpdir(), 'task-runner-'))
  const repo = join(dir, 'repo')
  const git = createRepo(repo)
  chmodSync(FAKE_CLAUDE, 0o755)
  const config = parseConfig({ repo, claudeBin: FAKE_CLAUDE, review: false }, join(dir, 'home'))
  return { dir, config, git, remove: () => rmSync(dir, { recursive: true, force: true }) }
}
