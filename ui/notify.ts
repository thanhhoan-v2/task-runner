import { useState } from 'react'
import type { TaskSummary } from '../src/board.ts'

const KEY = 'task-runner.notify'

export function useNotify() {
  const supported = 'Notification' in window
  const [on, setOn] = useState(() => supported && Notification.permission === 'granted' && localStorage.getItem(KEY) === 'on')
  const [error, setError] = useState<string>()

  const turn = async (wanted: boolean) => {
    const allowed = wanted && (await Notification.requestPermission()) === 'granted'
    setError(wanted && !allowed ? "Notifications are blocked. Allow them for this page in the browser's site settings." : undefined)
    localStorage.setItem(KEY, allowed ? 'on' : 'off')
    setOn(allowed)
  }

  const tell = (task: TaskSummary) => {
    if (!on || !document.hidden) return
    const title = task.status === 'failed' ? 'Task failed' : task.filesChanged === 0 ? 'The agent is waiting for your reply' : 'Ready for your review'
    const notification = new Notification(title, { body: task.title, tag: `task-${task.id}`, silent: true })
    notification.onclick = () => window.focus()
  }

  return { supported, on, error, turn, tell, dismiss: () => setError(undefined) }
}
