import { useEffect, useRef, useState } from 'react'
import { post, useAction, useTaskDetail } from './api.ts'
import { Diff } from './Diff.tsx'
import { Cost, Elapsed } from './Figures.tsx'

const STATUS = { todo: 'To do', running: 'Running', review: 'Waiting for your review', failed: 'Failed', done: 'Done' }

type Props = { id: number; version: number; running: boolean; onClose: () => void }

export function TaskPanel({ id, version, running, onClose }: Props) {
  const dialog = useRef<HTMLDialogElement>(null)
  const detail = useTaskDetail(id, version)
  const [note, setNote] = useState('')
  const { busy, error, run } = useAction()

  useEffect(() => {
    dialog.current?.showModal()
  }, [])

  const act = (action: string, body?: object) => run(() => post(`/api/tasks/${id}/${action}`, body))
  const discard = async () => {
    if (!confirm('Discard this task? Its branch and any work on it are deleted.')) return
    if (await act('discard')) dialog.current?.close()
  }

  const task = detail?.task
  const lastRun = detail?.runs.at(-1)
  const notes = detail?.runs.flatMap((r) => r.note ?? []) ?? []

  return (
    <dialog
      ref={dialog}
      className="panel"
      aria-labelledby="panel-title"
      onClose={onClose}
      onClick={(e) => e.target === dialog.current && dialog.current.close()}
    >
      {task && (
        <div className="panel-body">
          <header>
            <div>
              <p className="meta">
                <span className="num">#{task.id}</span>
                <span>{task.repo.split('/').pop()}</span>
                <span className={task.status === 'failed' ? 'error' : ''}>{STATUS[task.status]}</span>
                {task.status === 'running' && task.startedAt && <Elapsed since={task.startedAt} />}
                <Cost usd={task.costUsd} />
              </p>
              <h2 id="panel-title">{task.title}</h2>
            </div>
            <button type="button" onClick={() => dialog.current?.close()}>
              Close
            </button>
          </header>

          <div className="scroll">
            {task.details && <p className="prose">{task.details}</p>}
            {notes.map((text, i) => (
              <p key={i} className="prose quote">
                <span className="dim">Your note</span>
                {text}
              </p>
            ))}
            {task.note && (
              <p className="prose quote">
                <span className="dim">Your note, sent when the task starts</span>
                {task.note}
              </p>
            )}
            {task.error && <p className="prose error">{task.error}</p>}
            {(task.status === 'review' || task.status === 'done') && lastRun?.result && (
              <section>
                <h3>Summary</h3>
                <p className="prose">{lastRun.result}</p>
              </section>
            )}
            {detail.diff !== null && (
              <section>
                <h3>Changes</h3>
                <Diff text={detail.diff} />
              </section>
            )}
            {detail.log.length > 0 && (
              <details key={task.status} open={task.status === 'running' || task.status === 'failed'}>
                <summary>Activity ({detail.log.length})</summary>
                <ol className="log">
                  {detail.log.map((entry, i) => (
                    <li key={i} className={entry.kind}>
                      <span className="dim">{entry.label}</span>
                      <span>{entry.text}</span>
                    </li>
                  ))}
                </ol>
              </details>
            )}
          </div>

          {task.status !== 'done' && (
            <footer>
              {error && <p className="error prose" role="alert">{error}</p>}
              {(task.status === 'review' || task.status === 'failed') && (
                <>
                  <label htmlFor="note">{task.status === 'review' ? 'What should change' : 'Note for the retry (optional)'}</label>
                  <textarea id="note" rows={2} value={note} onChange={(e) => setNote(e.target.value)} />
                </>
              )}
              <div className="row">
                {task.status !== 'running' && (
                  <button type="button" className="ghost" disabled={busy} onClick={discard}>
                    Discard
                  </button>
                )}
                <span className="grow" />
                {task.status === 'todo' && (
                  <>
                    <button type="button" disabled={busy} onClick={() => act('top')}>
                      Move to top
                    </button>
                    <button type="button" className="primary" disabled={busy || running} onClick={() => act('start')}>
                      Run task
                    </button>
                  </>
                )}
                {task.status === 'running' && (
                  <button type="button" disabled={busy} onClick={() => act('stop')}>
                    Stop task
                  </button>
                )}
                {task.status === 'failed' && (
                  <button type="button" className="primary" disabled={busy} onClick={() => act('send-back', { note }).then((ok) => ok && setNote(''))}>
                    Try again
                  </button>
                )}
                {task.status === 'review' && (
                  <>
                    <button type="button" disabled={busy || !note.trim()} onClick={() => act('send-back', { note }).then((ok) => ok && setNote(''))}>
                      Send back
                    </button>
                    <button type="button" className="primary" disabled={busy} onClick={() => act('approve')}>
                      {detail.diff ? `Approve and merge into ${detail.branch ?? 'the checkout'}` : 'Mark as done'}
                    </button>
                  </>
                )}
              </div>
            </footer>
          )}
        </div>
      )}
    </dialog>
  )
}
