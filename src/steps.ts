import type { LogEntry } from './log.ts'

export type Step = 'read' | 'edit' | 'command' | 'message' | 'refused'

const READS = ['Read', 'Grep', 'Glob']
const EDITS = ['Edit', 'Write', 'NotebookEdit']

export function stepOf(entry: LogEntry): Step {
  if (entry.kind === 'text') return 'message'
  if (entry.problem) return 'refused'
  return READS.includes(entry.tool) ? 'read' : EDITS.includes(entry.tool) ? 'edit' : 'command'
}

export const headline = (entry: LogEntry): string =>
  entry.kind === 'text' ? entry.text : entry.command === null ? `${entry.tool} ${entry.title}`.trim() : entry.title
