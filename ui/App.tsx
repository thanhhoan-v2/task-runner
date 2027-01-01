import { useEffect, useState } from 'react'
import type { TaskSummary } from '../src/board.ts'
import { AddTask } from './AddTask.tsx'
import { post, useAction, useBoard } from './api.ts'
import { Card } from './Card.tsx'
import { Flow } from './Flow.tsx'
import { LessonsPanel } from './LessonsPanel.tsx'
import { useMoves } from './moves.ts'
import { useNotify } from './notify.ts'
import { TaskPanel } from './TaskPanel.tsx'

const RECENT_DONE = 20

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
  const [lessonsOpen, setLessonsOpen] = useState(false)
  const [allDone, setAllDone] = useState(false)
  const { busy, error, run } = useAction()
  const notify = useNotify()
  useMoves(state?.tasks, (task, _, to) => to === 'you' && notify.tell(task))

  const waiting = state?.tasks.filter((t) => t.status === 'review' || t.status === 'failed').length ?? 0
  useEffect(() => {
    document.title = waiting ? `(${waiting}) Task board` : 'Task board'
  }, [waiting])

  if (!state) return <p className="boot">{online ? 'Loading' : 'The server is not running. Start it with: pnpm board'}</p>

  const running = state.tasks.some((t) => t.status === 'running')
  const recentRepos = [...new Set(state.tasks.toSorted((a, b) => b.id - a.id).map((t) => t.repo))].slice(0, 5)

  return (
    <>
      <header className="top">
        <h1>Task board</h1>
        <div className="row switches">
          {notify.supported && (
            <label className="switch" title="When a task needs you and this page is in the background">
              <input type="checkbox" role="switch" checked={notify.on} onChange={(e) => notify.turn(e.target.checked)} />
              Notify me
            </label>
          )}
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
        </div>
      </header>

      {!online && <p className="banner" role="alert">Lost the connection to the server. Start it again with: pnpm board</p>}
      {error && <p className="banner" role="alert">{error}</p>}
      {notify.error && (
        <div className="banner row" role="alert">
          <span className="grow">{notify.error}</span>
          <button type="button" onClick={notify.dismiss}>
            Dismiss
          </button>
        </div>
      )}

      <Flow state={state} onOpenTask={setOpenId} onOpenLessons={() => setLessonsOpen(true)} />

      <main className="board">
        {COLUMNS.map((column) => {
          const tasks = state.tasks.filter(column.holds)
          if (column.title === 'Done') tasks.reverse()
          const shown = column.title === 'Done' && !allDone ? tasks.slice(0, RECENT_DONE) : tasks
          return (
            <section key={column.title} aria-label={column.title}>
              <h2>
                {column.title} <span className="dim num">{tasks.length}</span>
              </h2>
              {column.title === 'To do' && <AddTask recentRepos={recentRepos} />}
              {tasks.length ? (
                <ul>
                  {shown.map((t) => (
                    <li key={t.id}>
                      <Card task={t} canRun={!running} onOpen={() => setOpenId(t.id)} />
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="empty">{column.empty}</p>
              )}
              {shown.length < tasks.length && (
                <button type="button" className="more" onClick={() => setAllDone(true)}>
                  Show all {tasks.length} done tasks
                </button>
              )}
            </section>
          )
        })}
      </main>

      {openId !== undefined && (
        <TaskPanel key={openId} id={openId} version={version} running={running} lessons={state.lessons} onClose={() => setOpenId(undefined)} />
      )}
      {lessonsOpen && <LessonsPanel lessons={state.lessons} onClose={() => setLessonsOpen(false)} />}
    </>
  )
}
