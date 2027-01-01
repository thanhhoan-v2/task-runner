import { useEffect, useRef, useState } from 'react'
import { stepOf } from '../src/steps.ts'
import type { Finding, Lesson } from '../src/store.ts'
import { post, useAction, useTaskDetail } from './api.ts'
import { Diff } from './Diff.tsx'
import { Cost, Elapsed } from './Figures.tsx'
import { LessonItem } from './LessonItem.tsx'
import { Panel } from './Panel.tsx'
import { Prose } from './Prose.tsx'
import { Steps } from './Steps.tsx'
import { TaskEditor } from './TaskEditor.tsx'

const STATUS = { todo: 'To do', running: 'Running', review: 'Waiting for your review', failed: 'Failed', done: 'Done' }

type Props = { id: number; version: number; running: boolean; lessons: Lesson[]; onClose: () => void }

export function TaskPanel({ id, version, running, lessons, onClose }: Props) {
  const detail = useTaskDetail(id, version)
  const draftKey = `task-runner.note-${id}`
  const [note, setNoteText] = useState(() => sessionStorage.getItem(draftKey) ?? '')
  const setNote = (text: string) => {
    setNoteText(text)
    if (text) sessionStorage.setItem(draftKey, text)
    else sessionStorage.removeItem(draftKey)
  }
  const [lesson, setLesson] = useState<string>()
  const [editing, setEditing] = useState(false)
  const noteInput = useRef<HTMLTextAreaElement>(null)
  const editButton = useRef<HTMLButtonElement>(null)
  const wasEditing = useRef(false)
  useEffect(() => {
    if (wasEditing.current && !editing) editButton.current?.focus()
    wasEditing.current = editing
  }, [editing])
  const leaveEditing = () => {
    if (editing) setEditing(false)
    return editing
  }
  const { busy, error, run } = useAction()

  const act = (action: string, body?: object) => run(() => post(`/api/tasks/${id}/${action}`, body))
  const discard = async (close: () => void) => {
    if (!confirm('Discard this task? Its branch and any work on it are deleted.')) return
    if (await act('discard')) close()
  }

  const task = detail?.task
  const lastRun = detail?.runs.at(-1)
  const madeNoChanges = task?.status === 'review' && detail?.diff === ''
  const log = detail?.log.filter((entry) => entry.text !== lastRun?.result) ?? []
  const sendBack = async () => {
    if (await act('send-back', { note, lesson })) {
      setNote('')
      setLesson(undefined)
    }
  }
  const review = task?.status === 'review' ? lastRun?.review : null
  const copyFindings = (findings: Finding[]) => {
    const missing = findings.map((f) => `- ${f.text}`).filter((line) => !note.includes(line))
    setNote([note.trim(), ...missing].filter(Boolean).join('\n'))
    noteInput.current?.focus()
  }
  const suggested = lessons.filter((l) => l.status === 'proposed' && l.task_id === id)
  const repoName = task?.repo.split('/').pop()
  const notes = detail?.runs.flatMap((r) => r.note ?? []) ?? []

  return (
    <Panel titleId="panel-title" onClose={onClose} onEscape={leaveEditing}>
      {(close) => task && (
        <div className="panel-body">
          <header>
            <div>
              <p className="meta">
                <span className="num">#{task.id}</span>
                <span>{repoName}</span>
                <span className={task.status === 'failed' ? 'error' : ''}>{madeNoChanges ? 'No changes, waiting for your reply' : task.checking ? 'A second agent is checking the changes' : STATUS[task.status]}</span>
                {task.status === 'running' && task.startedAt && <Elapsed since={task.startedAt} />}
                <Cost usd={task.costUsd} />
              </p>
              <h2 id="panel-title">{task.title}</h2>
            </div>
            <button type="button" onClick={close}>
              Close
            </button>
          </header>

          <div className="scroll">
            {task.learning && <p className="dim live">Looking for lessons in your notes</p>}
            {suggested.length > 0 && (
              <section>
                <h3>Suggested lesson for later tasks in {repoName}</h3>
                <ul className="lessons">
                  {suggested.map((l) => (
                    <LessonItem key={l.id} lesson={l} />
                  ))}
                </ul>
              </section>
            )}
            {editing && <TaskEditor task={task} onDone={() => setEditing(false)} />}
            {task.details && !editing && <p className="prose">{task.details}</p>}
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
            {review && 'error' in review && <p className="dim">Not checked by a second agent: {review.error}</p>}
            {review && 'findings' in review && (
              <section>
                <h3>Check by a second agent</h3>
                {review.findings.length ? (
                  <>
                    <ol className="findings">
                      {review.findings.map((f, i) => (
                        <li key={i}>
                          <p className="prose">{f.text}</p>
                          {f.lesson !== null && <p className="dim">Breaks a lesson: {lessons.find((l) => l.id === f.lesson)?.text ?? 'since deleted'}</p>}
                        </li>
                      ))}
                    </ol>
                    <button type="button" onClick={() => copyFindings(review.findings)}>
                      Copy into your note
                    </button>
                  </>
                ) : (
                  <p className="dim">No concerns found.</p>
                )}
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
                <Steps steps={log.map(stepOf)} />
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

          {task.status !== 'done' && !editing && (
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
                    ref={noteInput}
                    rows={madeNoChanges ? 3 : 2}
                    value={note}
                    onChange={(e) => setNote(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' && (e.metaKey || e.ctrlKey) && note.trim() && !busy) sendBack()
                    }}
                  />
                  {(note.trim() || lesson !== undefined) && (
                    <label className="check">
                      <input type="checkbox" checked={lesson !== undefined} onChange={(e) => setLesson(e.target.checked ? (note.trim().includes('\n') ? '' : note.trim()) : undefined)} />
                      Remember for later tasks in {repoName}
                    </label>
                  )}
                  {lesson !== undefined && (
                    <>
                      <label htmlFor="lesson">Lesson, worded so it makes sense in any task</label>
                      <textarea id="lesson" rows={2} value={lesson} onChange={(e) => setLesson(e.target.value)} />
                    </>
                  )}
                </>
              )}
              <div className="row">
                {task.status !== 'running' && (
                  <button type="button" className="ghost" disabled={busy} onClick={() => discard(close)}>
                    Discard
                  </button>
                )}
                <span className="grow" />
                {task.status === 'todo' && (
                  <>
                    {!lastRun && (
                      <button type="button" ref={editButton} disabled={busy} onClick={() => setEditing(true)}>
                        Edit
                      </button>
                    )}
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
                    {task.checking ? 'Skip the check' : 'Stop task'}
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
    </Panel>
  )
}
