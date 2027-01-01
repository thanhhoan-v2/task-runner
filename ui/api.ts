import { useEffect, useState } from 'react'
import type { BoardState, RepoChoices, TaskDetail } from '../src/board.ts'

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(path, init)
  const body = await res.json()
  if (!res.ok) throw new Error(body.error ?? `Request failed (${res.status})`)
  return body as T
}

export const post = (path: string, body: object = {}) =>
  request(path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })

export function useBoard() {
  const [state, setState] = useState<BoardState>()
  const [version, setVersion] = useState(0)
  const [online, setOnline] = useState(true)

  useEffect(() => {
    const events = new EventSource('/api/events')
    events.onmessage = () => {
      setOnline(true)
      setVersion((v) => v + 1)
    }
    events.onerror = () => setOnline(false)
    return () => events.close()
  }, [])

  useEffect(() => {
    let current = true
    request<BoardState>('/api/state').then(
      (next) => current && setState(next),
      () => current && setOnline(false),
    )
    return () => {
      current = false
    }
  }, [version])

  return { state, version, online }
}

export function useRepos() {
  const [choices, setChoices] = useState<RepoChoices>()
  useEffect(() => {
    const load = () => request<RepoChoices>('/api/repos').then(setChoices, () => {})
    load()
    window.addEventListener('focus', load)
    return () => window.removeEventListener('focus', load)
  }, [])
  return choices
}

export function useTaskDetail(id: number, version: number) {
  const [detail, setDetail] = useState<TaskDetail>()
  useEffect(() => {
    let current = true
    request<TaskDetail>(`/api/tasks/${id}`).then(
      (next) => current && setDetail(next),
      () => {},
    )
    return () => {
      current = false
    }
  }, [id, version])
  return detail
}

export function useAction() {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string>()
  const run = async (action: () => Promise<unknown>): Promise<boolean> => {
    setBusy(true)
    setError(undefined)
    try {
      await action()
      return true
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
      return false
    } finally {
      setBusy(false)
    }
  }
  return { busy, error, run }
}
