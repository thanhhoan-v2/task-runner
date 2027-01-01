import type { LogEntry } from './log.ts'

export type Step = 'read' | 'edit' | 'command' | 'message' | 'refused'

const READS = ['Read', 'Grep', 'Glob']
const EDITS = ['Edit', 'Write', 'NotebookEdit']

export const stepOf = ({ kind, label }: LogEntry): Step =>
  kind === 'error' ? 'refused' : kind === 'text' ? 'message' : READS.includes(label) ? 'read' : EDITS.includes(label) ? 'edit' : 'command'
