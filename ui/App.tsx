import { useState } from 'react'
import type { TaskSummary } from '../src/board.ts'
import { AddTask } from './AddTask.tsx'
import { post, useAction, useBoard } from './api.ts'
import { Card } from './Card.tsx'
import { TaskPanel } from './TaskPanel.tsx'

type Column = { title: string; empty: string; holds: (t: TaskSummary) => boolean }

const COLUMNS: Column[] = [
  { title: 'To do', empty: 'No tasks waiting.', holds: (t) => t.status === 'todo' },
  { title: 'Running', empty: 'Run a task to see its progress here.', holds: (t) => t.status === 'running' },
  { title: 'Review', empty: 'Finished work waits here for your decision.', holds: (t) => t.status === 'review' || t.status === 'failed' },
  { title: 'Done', empty: 'Approved tasks are kept here.', holds: (t) => t.status === 'done' },
]

export function App() {
  const { state, version, online } = useBoard()
  const [openId, setOpenId] = useState<number>()
  const { busy, error, run } = useAction()

  if (!state) return <p className="boot">{online ? 'Loading' : 'The server is not running. Start it with: pnpm board'}</p>

  const running = state.tasks.some((t) => t.status === 'running')
  const recentRepos = [...new Set(state.tasks.toSorted((a, b) => b.id - a.id).map((t) => t.repo))].slice(0, 5)

  return (
    <>
      <header className="top">
        <h1>Task board</h1>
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
              {column.title === 'To do' && <AddTask recentRepos={recentRepos} />}
              {tasks.length ? (
                <ul>
                  {tasks.map((t) => (
                    <li key={t.id}>
                      <Card task={t} canRun={!running} onOpen={() => setOpenId(t.id)} />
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
