import { useRef, useState } from 'react'
import { post, useAction } from './api.ts'

export function AddTask() {
  const [title, setTitle] = useState('')
  const [details, setDetails] = useState('')
  const titleInput = useRef<HTMLInputElement>(null)
  const { busy, error, run } = useAction()

  const submit = async () => {
    if (!title.trim() || busy) return
    if (await run(() => post('/api/tasks', { title, details }))) {
      setTitle('')
      setDetails('')
      titleInput.current?.focus()
    }
  }

  return (
    <form
      className="add"
      onSubmit={(e) => {
        e.preventDefault()
        submit()
      }}
      onKeyDown={(e) => {
        if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) submit()
      }}
    >
      <label htmlFor="title">New task</label>
      <input id="title" ref={titleInput} value={title} onChange={(e) => setTitle(e.target.value)} placeholder="What should change" />
      {title && (
        <>
          <label htmlFor="details">Details and how to tell it is done</label>
          <textarea id="details" rows={4} value={details} onChange={(e) => setDetails(e.target.value)} />
          <button type="submit" disabled={busy || !title.trim()}>
            Add task
          </button>
        </>
      )}
      {error && <p className="error" role="alert">{error}</p>}
    </form>
  )
}
