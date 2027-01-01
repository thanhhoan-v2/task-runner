import { useState } from 'react'
import type { Step } from '../src/steps.ts'

const SHOWN = 240
const WORDS: Record<Step, [one: string, many: string]> = {
  read: ['read', 'reads'],
  edit: ['edit', 'edits'],
  command: ['command', 'commands'],
  message: ['message', 'messages'],
  refused: ['refused or failed', 'refused or failed'],
}

export function Steps({ steps }: { steps: Step[] }) {
  const [shownAtFirst] = useState(steps.length)
  const first = Math.max(0, steps.length - SHOWN)
  const kinds = (Object.keys(WORDS) as Step[]).map((kind) => ({ kind, count: steps.filter((s) => s === kind).length }))
  return (
    <div className="steps">
      <div className="trace" aria-hidden="true">
        <div>
          {steps.slice(first).map((step, i) => (
            <i key={first + i} className={`${step} ${first + i >= shownAtFirst ? 'new' : ''}`} />
          ))}
        </div>
      </div>
      <p className="legend">
        {kinds
          .filter((k) => k.count > 0)
          .map(({ kind, count }) => (
            <span key={kind}>
              <i className={kind} aria-hidden="true" />
              <span className="num">{count}</span> {WORDS[kind][count === 1 ? 0 : 1]}
            </span>
          ))}
      </p>
    </div>
  )
}
