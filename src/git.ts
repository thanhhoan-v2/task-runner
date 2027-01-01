import { execFile } from 'node:child_process'
import { promisify } from 'node:util'

const exec = promisify(execFile)

async function git(cwd: string, ...args: string[]): Promise<string> {
  const { stdout } = await exec('git', args, { cwd, maxBuffer: 256 * 1024 * 1024 })
  return stdout
}

export const headCommit = async (repo: string) => (await git(repo, 'rev-parse', 'HEAD')).trim()

export const createWorktree = (repo: string, path: string, branch: string, base: string) =>
  git(repo, 'worktree', 'add', '--quiet', '-b', branch, path, base)

export async function commitLeftovers(worktree: string, title: string): Promise<void> {
  if (!(await git(worktree, 'status', '--porcelain'))) return
  await git(worktree, 'add', '-A')
  await git(worktree, 'commit', '--quiet', '-m', title)
}

export const diff = (repo: string, base: string, branch: string) => git(repo, 'diff', base, branch, '--')
