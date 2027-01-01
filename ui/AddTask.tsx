import { useRef, useState } from 'react'
import { post, useAction, useRepos } from './api.ts'
import { RepoSelect } from './RepoSelect.tsx'

const LAST_REPO = 'task-runner.last-repo'

export function AddTask({ recentRepos }: { recentRepos: string[] }) {
  const choices = useRepos()
  const [picked, setPicked] = useState(() => localStorage.getItem(LAST_REPO))
  const repo = choices?.repos.find((r) => r.path === picked)?.path ?? choices?.defaultRepo ?? ''
  const pick = (path: string) => {
    setPicked(path)
    localStorage.setItem(LAST_REPO, path)
  }
  const [title, setTitle] = useState('')
  const [details, setDetails] = useState('')
  const titleInput = useRef<HTMLInputElement>(null)
  const { busy, error, run } = useAction()

  const submit = async () => {
    if (!title.trim() || !repo || busy) return
    if (await run(() => post('/api/tasks', { repo, title, details }))) {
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
      {choices && <RepoSelect repos={choices.repos} recent={recentRepos} value={repo} onChange={pick} />}
      <label htmlFor="title">New task</label>
      <input id="title" ref={titleInput} value={title} onChange={(e) => setTitle(e.target.value)} placeholder="What should change" />
      {title && (
        <>
          <label htmlFor="details">Details and how to tell it is done</label>
          <textarea id="details" rows={4} value={details} onChange={(e) => setDetails(e.target.value)} />
          <button type="submit" className="primary" disabled={busy || !title.trim()}>
            Add task
          </button>
        </>
      )}
      {error && <p className="error" role="alert">{error}</p>}
    </form>
  )
}
