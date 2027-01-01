import { existsSync, readFileSync } from 'node:fs'
import { parseEvent } from './agent.ts'

export type LogEntry = { kind: 'text' | 'tool' | 'error'; label: string; text: string }

type Block = { type?: string; text?: string; name?: string; input?: Record<string, unknown>; is_error?: boolean; content?: unknown }

const blocksOf = (event: Record<string, unknown>): Block[] => {
  const content = (event.message as { content?: unknown } | undefined)?.content
  return Array.isArray(content) ? (content as Block[]) : []
}

const describeInput = (input: Record<string, unknown> = {}) =>
  String(input.command ?? input.file_path ?? input.pattern ?? input.description ?? '')

const textOf = (content: unknown) =>
  typeof content === 'string'
    ? content
    : Array.isArray(content)
      ? (content as Block[]).map((b) => b.text ?? '').join('\n')
      : ''

// Claude Code appends advice for the agent to every refusal; it says nothing to a reader.
const withoutAdvice = (text: string) => text.replace(/ IMPORTANT: You \*may\* attempt[^]*$/, '')

export function parseLog(raw: string): LogEntry[] {
  return raw.split('\n').flatMap((line): LogEntry[] => {
    const event = parseEvent(line)
    if (event?.type === 'assistant')
      return blocksOf(event).flatMap((b): LogEntry[] => {
        if (b.type === 'text' && b.text?.trim()) return [{ kind: 'text', label: 'Claude', text: b.text }]
        if (b.type === 'tool_use') return [{ kind: 'tool', label: b.name ?? 'Tool', text: describeInput(b.input) }]
        return []
      })
    if (event?.type === 'user')
      return blocksOf(event)
        .filter((b) => b.type === 'tool_result' && b.is_error)
        .map((b) => ({ kind: 'error', label: 'Refused or failed', text: withoutAdvice(textOf(b.content)).slice(0, 2000) }))
    return []
  })
}

export const readLog = (path: string | null | undefined): LogEntry[] =>
  path && existsSync(path) ? parseLog(readFileSync(path, 'utf8')) : []
