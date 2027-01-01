import type { TaskSummary } from '../src/board.ts'
import { Cost, Elapsed } from './Figures.tsx'

export function Card({ task, onOpen }: { task: TaskSummary; onOpen: () => void }) {
  return (
    <button type="button" className={`card ${task.status}`} onClick={onOpen}>
      <span className="title">{task.title}</span>
      {task.error && <span className="error clamp">{task.error}</span>}
      {task.note && <span className="dim clamp">Your note: {task.note}</span>}
      <span className="meta">
        <span className="num">#{task.id}</span>
        <span>{task.repo.split('/').pop()}</span>
        {task.status === 'failed' && <span className="error">Failed</span>}
        {task.status === 'running' && task.startedAt && <Elapsed since={task.startedAt} />}
        <Cost usd={task.costUsd} />
      </span>
    </button>
  )
}
