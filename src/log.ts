import { existsSync, readFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { parseEvent } from './agent.ts'

export type ToolEntry = {
  kind: 'tool'
  tool: string
  title: string
  command: string | null
  problem: { kind: 'refused' | 'failed'; output: string } | null
}
export type LogEntry = { kind: 'text'; text: string } | ToolEntry

type Block = { type?: string; text?: string; id?: string; tool_use_id?: string; name?: string; input?: Record<string, unknown>; is_error?: boolean; content?: unknown }

const blocksOf = (event: Record<string, unknown>): Block[] => {
  const content = (event.message as { content?: unknown } | undefined)?.content
  return Array.isArray(content) ? (content as Block[]) : []
}

const textOf = (content: unknown) =>
  typeof content === 'string'
    ? content
    : Array.isArray(content)
      ? (content as Block[]).map((b) => b.text ?? '').join('\n')
      : ''

// Claude Code appends advice for the agent to every refusal; it says nothing to a reader.
const withoutAdvice = (text: string) => text.replace(/ IMPORTANT: You \*may\* attempt[^]*$/, '')

const shortener = (folder: string) => (text: string) =>
  (folder ? text.replaceAll(new RegExp(`cd ${RegExp.escape(folder)}/?\\s*(?:&&|;)\\s*`, 'g'), '').replaceAll(`${folder}/`, '') : text).replaceAll(homedir(), '~')

const MAX_OUTPUT = 2000

const nameOfFile = (path: string) => (/^[~/]/.test(path) ? path.split('/').slice(-2).join('/') : path)

function toolEntry({ name = 'Tool', input = {} }: Block, shorten: (text: string) => string): ToolEntry {
  const command = typeof input.command === 'string' ? shorten(input.command).trim() : null
  const file = typeof input.file_path === 'string' ? nameOfFile(shorten(input.file_path)) : null
  const title = shorten(String(input.description ?? command ?? file ?? input.pattern ?? ''))
  return { kind: 'tool', tool: name, title, command, problem: null }
}

function endOf(output: string): string {
  if (output.length <= MAX_OUTPUT) return output
  return `${output.split('\n', 1)[0]!.slice(0, 200)}\n...\n${output.slice(-MAX_OUTPUT)}`
}

export function parseLog(raw: string): LogEntry[] {
  const entries: LogEntry[] = []
  const calls = new Map<string, ToolEntry>()
  let shorten = shortener('')
  for (const line of raw.split('\n')) {
    const event = parseEvent(line)
    if (event?.type === 'system' && typeof event.cwd === 'string') shorten = shortener(event.cwd)
    if (event?.type === 'assistant')
      for (const block of blocksOf(event)) {
        if (block.type === 'text' && block.text?.trim()) entries.push({ kind: 'text', text: block.text })
        if (block.type !== 'tool_use') continue
        const entry = toolEntry(block, shorten)
        entries.push(entry)
        if (block.id) calls.set(block.id, entry)
      }
    if (event?.type === 'user')
      for (const block of blocksOf(event)) {
        const call = calls.get(block.tool_use_id ?? '')
        if (block.type !== 'tool_result' || !block.is_error || !call) continue
        const output = withoutAdvice(textOf(block.content))
        call.problem = { kind: output.startsWith('Permission to use') ? 'refused' : 'failed', output: endOf(shorten(output)) }
      }
  }
  return entries
}

export const readLog = (path: string | null | undefined): LogEntry[] =>
  path && existsSync(path) ? parseLog(readFileSync(path, 'utf8')) : []
