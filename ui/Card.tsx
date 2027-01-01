import type { TaskSummary } from '../src/board.ts'
import { post, useAction } from './api.ts'
import { Cost, Elapsed } from './Figures.tsx'

type Props = { task: TaskSummary; canRun: boolean; onOpen: () => void }

const Outcome = ({ files }: { files: number }) =>
  files === 0 ? <strong>No changes</strong> : <span>{files === 1 ? '1 file' : `${files} files`}</span>

export function Card({ task, canRun, onOpen }: Props) {
  const { busy, error, run } = useAction()
  return (
    <article className={`card ${task.status}`}>
      <button type="button" className="open" onClick={onOpen}>
        {task.title}
      </button>
      {task.error && <p className="error clamp">{task.error}</p>}
      {task.note && <p className="dim clamp">Your note: {task.note}</p>}
      {task.checking && <p className="dim clamp">A second agent is checking the changes</p>}
      {task.activity && (
        <p className="dim clamp">
          {task.activity.label}: {task.activity.text}
        </p>
      )}
      <div className="meta">
        <span className="num">#{task.id}</span>
        <span className="repo">{task.repo.split('/').pop()}</span>
        {task.status === 'failed' && <span className="error">Failed</span>}
        {task.status === 'running' && task.startedAt && <Elapsed since={task.startedAt} />}
        {task.filesChanged !== null && <Outcome files={task.filesChanged} />}
        {task.concerns !== null && (task.concerns ? <strong>{task.concerns === 1 ? '1 concern' : `${task.concerns} concerns`}</strong> : <span>No concerns</span>)}
        <Cost usd={task.costUsd} />
        {task.status === 'todo' && (
          <button
            type="button"
            className="run"
            aria-label={`Run task: ${task.title}`}
            title={canRun ? undefined : 'Another task is running'}
            disabled={busy || !canRun}
            onClick={() => run(() => post(`/api/tasks/${task.id}/start`))}
          >
            Run
          </button>
        )}
      </div>
      {error && <p className="error" role="alert">{error}</p>}
    </article>
  )
}
