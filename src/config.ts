import { existsSync, readFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'

export type Config = {
  home: string
  claudeBin: string
  repo: string
  model: string
  maxBudgetUsd: number
  allowedCommands: string[]
}

export const defaultHome = () => process.env.TASK_RUNNER_HOME ?? join(homedir(), '.task-runner')

export function loadConfig(home = defaultHome()): Config {
  const path = join(home, 'config.json')
  if (!existsSync(path)) throw new Error(`No config at ${path}. Create it with: {"repo": "/path/to/repo"}`)
  return parseConfig(JSON.parse(readFileSync(path, 'utf8')), home)
}

export function parseConfig(raw: unknown, home: string): Config {
  if (typeof raw !== 'object' || raw === null) throw new Error('config.json must be an object')
  const { repo, model = 'claude-sonnet-5-6', maxBudgetUsd = 3, allowedCommands = [], claudeBin = 'claude' } =
    raw as Record<string, unknown>
  if (typeof repo !== 'string' || !existsSync(join(repo, '.git')))
    throw new Error(`config.json: "repo" must be the path of a git repository, got ${JSON.stringify(repo)}`)
  if (typeof model !== 'string') throw new Error('config.json: "model" must be a string')
  if (typeof claudeBin !== 'string') throw new Error('config.json: "claudeBin" must be a string')
  if (typeof maxBudgetUsd !== 'number' || !(maxBudgetUsd > 0))
    throw new Error('config.json: "maxBudgetUsd" must be a positive number')
  if (!Array.isArray(allowedCommands) || !allowedCommands.every((c) => typeof c === 'string'))
    throw new Error('config.json: "allowedCommands" must be a list of strings')
  return { home, claudeBin, repo, model, maxBudgetUsd, allowedCommands }
}
