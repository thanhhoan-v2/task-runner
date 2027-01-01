import type { LogEntry } from '../src/log.ts'
import { headline, stepOf } from '../src/steps.ts'
import { Prose } from './Prose.tsx'

type Row = { entry: LogEntry; times: number }

function withoutRepeats(entries: LogEntry[]): Row[] {
  const rows: Row[] = []
  for (const entry of entries) {
    const last = rows.at(-1)
    const repeats = last && entry.kind === 'tool' && !entry.problem && !entry.command && last.entry.kind === 'tool' && !last.entry.problem && headline(last.entry) === headline(entry)
    if (repeats) last.times++
    else rows.push({ entry, times: 1 })
  }
  return rows
}

export const Log = ({ entries }: { entries: LogEntry[] }) => (
  <ol className="log">
    {withoutRepeats(entries).map((row, i) => (
      <li key={i}>{row.entry.kind === 'text' ? <Prose text={row.entry.text} /> : <ToolRow {...row} />}</li>
    ))}
  </ol>
)

function ToolRow({ entry, times }: Row) {
  if (entry.kind !== 'tool') return null
  const { command, problem } = entry
  const line = (
    <>
      <i className={stepOf(entry)} aria-hidden="true" />
      <span className="what">{headline(entry)}</span>
      {times > 1 && <span className="num">{times} times</span>}
      {problem && <span className="error">{problem.kind === 'refused' ? 'Refused' : 'Failed'}</span>}
    </>
  )
  if (!problem && (!command || command === entry.title)) return <div className="step">{line}</div>
  return (
    <details>
      <summary className="step">{line}</summary>
      {command && <pre tabIndex={0} aria-label="Command">{command}</pre>}
      {problem && <pre tabIndex={0} aria-label="Output">{problem.output}</pre>}
    </details>
  )
}
