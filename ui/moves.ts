import { useEffect, useRef } from 'react'
import type { TaskSummary } from '../src/board.ts'

export type Stop = 'todo' | 'agent' | 'check' | 'you' | 'done'

export const stopOf = (task: TaskSummary): Stop =>
  task.status === 'todo' ? 'todo' : task.status === 'done' ? 'done' : task.status === 'running' ? (task.checking ? 'check' : 'agent') : 'you'

export function useMoves(tasks: TaskSummary[] | undefined, onMove: (task: TaskSummary, from: Stop, to: Stop) => void) {
  const known = useRef(new Map<number, Stop>())
  useEffect(() => {
    for (const task of tasks ?? []) {
      const from = known.current.get(task.id)
      const to = stopOf(task)
      if (from && from !== to) onMove(task, from, to)
      known.current.set(task.id, to)
    }
  }, [tasks])
}
