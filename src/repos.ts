import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { basename, join, relative } from 'node:path'
import { type Config, settingsFor } from './config.ts'

export type RepoInfo = { path: string; name: string; group: string; branch: string | null; allowedCommands: string[] }

const MAX_DEPTH = 3

// Linked worktrees have a .git file instead of a folder; they are not separate repos.
const isRepo = (path: string) => statSync(join(path, '.git'), { throwIfNoEntry: false })?.isDirectory() ?? false

export function readBranch(repo: string): string | null {
  if (!isRepo(repo)) return null
  return readFileSync(join(repo, '.git', 'HEAD'), 'utf8').match(/^ref: refs\/heads\/(.+)$/m)?.[1] ?? null
}

function findRepos(folder: string, depth = MAX_DEPTH): string[] {
  if (depth === 0 || !existsSync(folder)) return []
  return readdirSync(folder, { withFileTypes: true })
    .filter((e) => e.isDirectory() && !e.name.startsWith('.') && e.name !== 'node_modules')
    .map((e) => join(folder, e.name))
    .flatMap((path) => [...(isRepo(path) ? [path] : []), ...findRepos(path, depth - 1)])
}

export function listRepos(config: Config): RepoInfo[] {
  const describe = (path: string, name: string, group: string): RepoInfo => ({
    path,
    name,
    group,
    branch: readBranch(path),
    allowedCommands: settingsFor(config, path).allowedCommands,
  })
  const inFolders = config.repoFolders.flatMap((folder) =>
    findRepos(folder).map((path) => describe(path, relative(folder, path), basename(folder))),
  )
  const others = [...new Set([config.repo, ...config.repos.keys()])]
    .filter((path) => existsSync(join(path, '.git')) && !inFolders.some((r) => r.path === path))
    .map((path) => describe(path, basename(path), 'Other'))
  return [...others, ...inFolders]
}
