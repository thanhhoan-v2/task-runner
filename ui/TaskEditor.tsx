import { useState } from 'react'
import type { Task } from '../src/store.ts'
import { post, useAction } from './api.ts'

export function TaskEditor({ task, onDone }: { task: Task; onDone: () => void }) {
  const [title, setTitle] = useState(task.title)
  const [details, setDetails] = useState(task.details)
  const { busy, error, run } = useAction()
  const save = async () => {
    if (await run(() => post(`/api/tasks/${task.id}/edit`, { title, details }))) onDone()
  }
  return (
    <form
      className="add"
      onSubmit={(e) => {
        e.preventDefault()
        save()
      }}
    >
      <label htmlFor="edit-title">Title</label>
      <input id="edit-title" autoFocus value={title} onChange={(e) => setTitle(e.target.value)} />
      <label htmlFor="edit-details">Details and how to tell it is done</label>
      <textarea id="edit-details" rows={8} value={details} onChange={(e) => setDetails(e.target.value)} />
      {error && <p className="error" role="alert">{error}</p>}
      <div className="row">
        <button type="submit" className="primary" disabled={busy || !title.trim()}>
          Save task
        </button>
        <button type="button" className="ghost" onClick={onDone}>
          Cancel
        </button>
      </div>
    </form>
  )
}
