import { useState } from 'react'
import type { Lesson } from '../src/store.ts'
import { post, useAction } from './api.ts'

const OFTEN = 2

export function LessonItem({ lesson }: { lesson: Lesson }) {
  const [draft, setDraft] = useState<string>()
  const [enforced, setEnforced] = useState(false)
  const { busy, error, run } = useAction()
  const act = (action: string, body?: object) => run(() => post(`/api/lessons/${lesson.id}/${action}`, body))
  const proposed = lesson.status === 'proposed'
  const inputId = `lesson-${lesson.id}`

  const save = async () => {
    if (await act('keep', { text: draft ?? lesson.text })) setDraft(undefined)
  }

  return (
    <li className="lesson">
      {draft === undefined ? (
        <p className="prose">{lesson.text}</p>
      ) : (
        <>
          <label htmlFor={inputId}>Lesson</label>
          <textarea id={inputId} rows={3} autoFocus value={draft} onChange={(e) => setDraft(e.target.value)} />
        </>
      )}
      <p className="meta">
        <span>From: {lesson.task_title}</span>
        {lesson.broken > 0 && <strong>{lesson.broken === 1 ? 'Broken once' : `Broken ${lesson.broken} times`}</strong>}
      </p>
      <div className="row">
        {draft !== undefined ? (
          <>
            <button type="button" disabled={busy || !draft.trim()} onClick={save}>
              {proposed ? 'Keep lesson' : 'Save lesson'}
            </button>
            <button type="button" className="ghost" onClick={() => setDraft(undefined)}>
              Cancel
            </button>
          </>
        ) : (
          <>
            {proposed && (
              <button type="button" disabled={busy} onClick={save}>
                Keep lesson
              </button>
            )}
            <button type="button" disabled={busy} onClick={() => setDraft(lesson.text)}>
              Edit
            </button>
            {!proposed && lesson.broken >= OFTEN && (
              <button
                type="button"
                disabled={busy || enforced}
                title="Adds a task to write a lint rule, type or test for this lesson"
                onClick={async () => setEnforced(await act('enforce'))}
              >
                {enforced ? 'Task added' : 'Add a task to enforce it'}
              </button>
            )}
            <button type="button" className="ghost" disabled={busy} onClick={() => (proposed || confirm('Delete this lesson? Agents stop getting it.')) && act('dismiss')}>
              {proposed ? 'Dismiss' : 'Delete'}
            </button>
          </>
        )}
      </div>
      {error && <p className="error" role="alert">{error}</p>}
    </li>
  )
}
