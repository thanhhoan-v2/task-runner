import { execFile } from 'node:child_process'
import { existsSync } from 'node:fs'
import { promisify } from 'node:util'
import { UserError } from './errors.ts'

const exec = promisify(execFile)

async function git(cwd: string, ...args: string[]): Promise<string> {
  const { stdout } = await exec('git', args, { cwd, maxBuffer: 256 * 1024 * 1024 })
  return stdout
}

const resolve = async (repo: string, ref: string) => (await git(repo, 'rev-parse', ref)).trim()

export const headCommit = (repo: string) => resolve(repo, 'HEAD')

export const createWorktree = (repo: string, path: string, branch: string, base: string) =>
  git(repo, 'worktree', 'add', '--quiet', '-b', branch, path, base)

export const isDirty = async (worktree: string) => (await git(worktree, 'status', '--porcelain')) !== ''

export async function commitLeftovers(worktree: string, title: string): Promise<void> {
  if (!(await isDirty(worktree))) return
  await git(worktree, 'add', '-A')
  await git(worktree, 'commit', '--quiet', '-m', title)
}

export const diff = (repo: string, from: string, to: string, folder = '') =>
  git(repo, 'diff', `--src-prefix=a/${folder}`, `--dst-prefix=b/${folder}`, from, to, '--')

export const countChangedFiles = async (repo: string, from: string, to: string) =>
  listPaths(await git(repo, 'diff', '--name-only', '-z', from, to, '--')).length

const listPaths = (output: string) => output.split('\0').filter(Boolean)

async function squashMessage(repo: string, base: string, branch: string, title: string): Promise<string> {
  const subjects = (await git(repo, 'log', '--reverse', '--format=%s', `${base}..${branch}`)).trim().split('\n')
  if (subjects.length === 1) return (await git(repo, 'log', '-1', '--format=%B', branch)).trim()
  return `${subjects[0] || title}\n\n${subjects.slice(1).map((s) => `- ${s}`).join('\n')}`
}

export async function prepareSquash(repo: string, base: string, branch: string, title: string): Promise<string | null> {
  const head = await headCommit(repo)
  const merged = await exec('git', ['merge-tree', '--write-tree', '--name-only', '--no-messages', '-z', head, branch], {
    cwd: repo,
    maxBuffer: 256 * 1024 * 1024,
  }).catch((error: { code?: number; stdout?: string }) => {
    if (error.code !== 1) throw error
    const files = listPaths(error.stdout ?? '').slice(1)
    throw new UserError(`Conflicts with newer commits in: ${files.join(', ')}. Send the task back and ask for a rebase.`)
  })
  const tree = listPaths(merged.stdout)[0]!
  if (tree === (await resolve(repo, 'HEAD^{tree}'))) return null

  const changed = listPaths(await git(repo, 'diff', '--name-only', '--no-renames', '-z', head, tree))
  const local = await git(repo, '--literal-pathspecs', 'status', '--porcelain', '--', ...changed)
  if (local)
    throw new UserError(
      `You have uncommitted edits in files this task changes. Commit or stash them, then approve again:\n${local.trimEnd()}`,
    )

  const message = await squashMessage(repo, base, branch, title)
  return (await git(repo, 'commit-tree', tree, '-p', head, '-m', message)).trim()
}

export const fastForward = (repo: string, commit: string) => git(repo, 'merge', '--ff-only', '--quiet', commit)

export async function removeWorktree(repo: string, path: string, branch: string, force: boolean): Promise<void> {
  if (existsSync(path)) await git(repo, 'worktree', 'remove', ...(force ? ['--force'] : []), path)
  if (await git(repo, 'branch', '--list', branch)) await git(repo, 'branch', '-D', '--quiet', branch)
}
