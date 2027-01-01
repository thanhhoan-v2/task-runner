import { useState } from 'react'
import type { TaskSummary } from '../src/board.ts'
import { AddTask } from './AddTask.tsx'
import { post, useAction, useBoard } from './api.ts'
import { Card } from './Card.tsx'
import { TaskPanel } from './TaskPanel.tsx'

type Column = { title: string; empty: string; holds: (t: TaskSummary) => boolean }

const COLUMNS: Column[] = [
  { title: 'To do', empty: 'Add a task to get started.', holds: (t) => t.status === 'todo' },
  { title: 'Running', empty: 'Nothing is running.', holds: (t) => t.status === 'running' },
  { title: 'Review', empty: 'Finished tasks wait here for you.', holds: (t) => t.status === 'review' || t.status === 'failed' },
  { title: 'Done', empty: 'Approved tasks end up here.', holds: (t) => t.status === 'done' },
]

export function App() {
  const { state, version, online } = useBoard()
  const [openId, setOpenId] = useState<number>()
  const { busy, error, run } = useAction()

  if (!state) return <p className="boot">{online ? 'Loading' : 'The server is not running. Start it with: pnpm board'}</p>

  const running = state.tasks.some((t) => t.status === 'running')
  const waiting = state.tasks.some((t) => t.status === 'todo')

  return (
    <>
      <header className="top">
        <div className="where">
          <h1>{state.repo.split('/').pop()}</h1>
          <span className="mono dim">{state.branch || 'detached HEAD'}</span>
        </div>
        <div className="row">
          <label className="switch">
            <input
              type="checkbox"
              role="switch"
              checked={state.autoRun}
              disabled={busy}
              onChange={(e) => run(() => post('/api/auto-run', { on: e.target.checked }))}
            />
            Run the whole list
          </label>
          <button
            type="button"
            className="primary"
            disabled={busy || running || !waiting}
            onClick={() => run(() => post(`/api/tasks/${state.tasks.find((t) => t.status === 'todo')!.id}/start`))}
          >
            Run next task
          </button>
        </div>
      </header>

      {!online && <p className="banner" role="alert">Lost the connection to the server. Start it again with: pnpm board</p>}
      {error && <p className="banner" role="alert">{error}</p>}

      <main className="board">
        {COLUMNS.map((column) => {
          const tasks = state.tasks.filter(column.holds)
          if (column.title === 'Done') tasks.reverse()
          return (
            <section key={column.title} aria-label={column.title}>
              <h2>
                {column.title} <span className="dim num">{tasks.length}</span>
              </h2>
              {column.title === 'To do' && <AddTask />}
              {tasks.length ? (
                <ul>
                  {tasks.map((t) => (
                    <li key={t.id}>
                      <Card task={t} onOpen={() => setOpenId(t.id)} />
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="empty">{column.empty}</p>
              )}
            </section>
          )
        })}
      </main>

      {openId !== undefined && (
        <TaskPanel key={openId} id={openId} version={version} running={running} onClose={() => setOpenId(undefined)} />
      )}
    </>
  )
}
