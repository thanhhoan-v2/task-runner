import { useEffect, useRef, useState } from 'react'
import { post, useAction, useTaskDetail } from './api.ts'
import { Diff } from './Diff.tsx'
import { Cost, Elapsed } from './Figures.tsx'
import { Prose } from './Prose.tsx'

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
  const madeNoChanges = task?.status === 'review' && detail?.diff === ''
  const log = detail?.log.filter((entry) => entry.text !== lastRun?.result) ?? []
  const sendBack = async () => {
    if (await act('send-back', { note })) setNote('')
  }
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
                <span className={task.status === 'failed' ? 'error' : ''}>{madeNoChanges ? 'No changes, waiting for your reply' : STATUS[task.status]}</span>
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
                <h3>{madeNoChanges ? 'Reply from the agent' : 'Summary'}</h3>
                <Prose text={lastRun.result} />
              </section>
            )}
            {detail.diff && (
              <section>
                <h3>Changes</h3>
                <Diff text={detail.diff} />
              </section>
            )}
            {log.length > 0 && (
              <details key={task.status} open={task.status === 'running' || task.status === 'failed'}>
                <summary>Activity <span className="dim num">{log.length}</span></summary>
                <ol className="log">
                  {log.map((entry, i) => (
                    <li key={i} className={entry.kind}>
                      <span className="dim">{entry.label}</span>
                      {entry.kind === 'text' ? <Prose text={entry.text} /> : <span>{entry.text}</span>}
                    </li>
                  ))}
                </ol>
              </details>
            )}
          </div>

          {task.status !== 'done' && (
            <footer>
              {error && <p className="error prose" role="alert">{error}</p>}
              {lastRun && lastRun.checkouts.length > 1 && detail.targets.length > 0 && (
                <p className="dim">
                  Changes: {detail.targets.map((t) => `${t.name} (${t.branch ?? 'current commit'})`).join(', ')}
                </p>
              )}
              {(task.status === 'review' || task.status === 'failed') && (
                <>
                  <label htmlFor="note">
                    {task.status === 'failed' ? 'Note for the retry (optional)' : madeNoChanges ? 'Your reply' : 'What should change'}
                  </label>
                  <textarea
                    id="note"
                    rows={madeNoChanges ? 3 : 2}
                    value={note}
                    onChange={(e) => setNote(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' && (e.metaKey || e.ctrlKey) && note.trim() && !busy) sendBack()
                    }}
                  />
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
                  <button type="button" className="primary" disabled={busy} onClick={sendBack}>
                    Try again
                  </button>
                )}
                {task.status === 'review' && (
                  <>
                    {madeNoChanges && (
                      <button type="button" disabled={busy} onClick={() => act('approve')}>
                        Mark as done
                      </button>
                    )}
                    <button type="button" className={madeNoChanges ? 'primary' : ''} disabled={busy || !note.trim()} onClick={sendBack}>
                      {madeNoChanges ? 'Send reply' : 'Send back'}
                    </button>
                    {!madeNoChanges && (
                      <button type="button" className="primary" disabled={busy} onClick={() => act('approve')}>
                        {detail.targets.length > 1
                          ? `Approve and merge ${detail.targets.length} repos`
                          : `Approve and merge into ${detail.targets[0]?.branch ?? 'the checkout'}`}
                      </button>
                    )}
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
