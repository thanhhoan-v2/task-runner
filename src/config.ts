import { existsSync, readFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { isRecord } from './parse.ts'

export type RepoSettings = { setup: string | null; allowedCommands: string[] }

export type Config = {
  home: string
  claudeBin: string
  repo: string
  repoFolders: string[]
  workspaces: string[]
  repos: Map<string, RepoSettings>
  model: string
  review: boolean
  reviewModel: string
  maxBudgetUsd: number
}

export const defaultHome = () => process.env.TASK_RUNNER_HOME ?? join(homedir(), '.task-runner')

export function loadConfig(home = defaultHome()): Config {
  const path = join(home, 'config.json')
  if (!existsSync(path)) throw new Error(`No config at ${path}. Create it with: {"repo": "/path/to/repo"}`)
  return parseConfig(JSON.parse(readFileSync(path, 'utf8')), home)
}

const expandHome = (path: string) => path.replace(/^~(?=\/|$)/, homedir())

function textList(value: unknown, field: string): string[] {
  if (!Array.isArray(value) || !value.every((v) => typeof v === 'string'))
    throw new Error(`config.json: "${field}" must be a list of strings`)
  return value
}

function parseRepoSettings(path: string, raw: unknown): RepoSettings {
  if (!isRecord(raw)) throw new Error(`config.json: "repos" entry for ${path} must be an object`)
  const { setup = null, allowedCommands = [] } = raw
  if (setup !== null && typeof setup !== 'string') throw new Error(`config.json: "setup" for ${path} must be a string`)
  return { setup, allowedCommands: textList(allowedCommands, 'allowedCommands') }
}

export function parseConfig(raw: unknown, home: string): Config {
  if (!isRecord(raw)) throw new Error('config.json must be an object')
  const { repo, repoFolders = [], workspaces = [], repos = {}, model = 'claude-sonnet-5-6', maxBudgetUsd = 3, claudeBin = 'claude' } = raw
  const { review = true, reviewModel = model } = raw
  if (typeof repo !== 'string' || !existsSync(join(expandHome(repo), '.git')))
    throw new Error(`config.json: "repo" must be the path of a git repository, got ${JSON.stringify(repo)}`)
  if (typeof model !== 'string') throw new Error('config.json: "model" must be a string')
  if (typeof review !== 'boolean') throw new Error('config.json: "review" must be true or false')
  if (typeof reviewModel !== 'string') throw new Error('config.json: "reviewModel" must be a string')
  if (typeof claudeBin !== 'string') throw new Error('config.json: "claudeBin" must be a string')
  if (typeof maxBudgetUsd !== 'number' || !(maxBudgetUsd > 0))
    throw new Error('config.json: "maxBudgetUsd" must be a positive number')
  if (!isRecord(repos)) throw new Error('config.json: "repos" must be an object')
  const workspacePaths = textList(workspaces, 'workspaces').map(expandHome)
  const missing = workspacePaths.find((path) => !existsSync(path))
  if (missing) throw new Error(`config.json: "workspaces" folder does not exist: ${missing}`)
  return {
    home,
    claudeBin,
    repo: expandHome(repo),
    repoFolders: textList(repoFolders, 'repoFolders').map(expandHome),
    workspaces: workspacePaths,
    repos: new Map(Object.entries(repos).map(([path, value]) => [expandHome(path), parseRepoSettings(path, value)])),
    model,
    review,
    reviewModel,
    maxBudgetUsd,
  }
}

export const settingsFor = (config: Config, repo: string): RepoSettings =>
  config.repos.get(repo) ?? { setup: null, allowedCommands: [] }
