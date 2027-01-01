import { type ReactNode, useState } from 'react'
import type { BoardState, TaskSummary } from '../src/board.ts'
import { Elapsed } from './Figures.tsx'
import { type Stop, stopOf, useMoves } from './moves.ts'
import { Steps } from './Steps.tsx'

type Props = { state: BoardState; onOpenTask: (id: number) => void; onOpenLessons: () => void }
type Trip = { count: number; hop: number }
type Place = Stop | 'back' | `at-${Stop}`

const NAMES: Record<Stop, string> = { todo: 'To do', agent: 'Running', check: 'Check', you: 'Review', done: 'Done' }
const NEWS: Record<Stop, string> = { todo: 'is back in the list', agent: 'started', check: 'is being checked', you: 'needs your review', done: 'is done' }

const Moving = ({ trip, className }: { trip: Trip | undefined; className: string }) =>
  trip && <i key={trip.count} className={`${className} hop-${trip.hop}`} aria-hidden="true" />

export function Flow({ state, onOpenTask, onOpenLessons }: Props) {
  const stops: Stop[] = state.checksWork ? ['todo', 'agent', 'check', 'you', 'done'] : ['todo', 'agent', 'you', 'done']
  const [trips, setTrips] = useState<Partial<Record<Place, Trip>>>({})
  const [news, setNews] = useState('')
  useMoves(state.tasks, (task, from, to) => {
    const [start, end] = [stops.indexOf(from), stops.indexOf(to)]
    const links: Place[] = end > start ? stops.slice(start, end) : from === 'you' ? ['back'] : []
    const moved: [Place, number][] = [...links.map((l, hop) => [l, hop] as [Place, number]), [`at-${to}`, links.length]]
    setTrips((t) => ({ ...t, ...Object.fromEntries(moved.map(([place, hop]) => [place, { count: (t[place]?.count ?? 0) + 1, hop }])) }))
    setNews(`${task.title} ${NEWS[to]}`)
  })

  const at = (stop: Stop) => state.tasks.filter((t) => stopOf(t) === stop)
  const checked = at('check')[0]
  const waiting = at('you')
  const proposed = state.lessons.filter((l) => l.status === 'proposed').length
  const kept = state.lessons.length - proposed

  const Count = ({ stop }: { stop: Stop }) => (
    <>
      <span className="count num">{at(stop).length}</span>
      <span className="label">{NAMES[stop]}</span>
    </>
  )
  const nodes: Record<Stop, ReactNode> = {
    todo: <div className="node small"><Count stop="todo" /></div>,
    agent: <AgentNode task={at('agent')[0] ?? checked} next={at('todo')[0]} arrival={<Moving trip={trips['at-agent']} className="arrival" />} onOpen={onOpenTask} />,
    check: (
      <div className="node small">
        <Moving trip={trips['at-check']} className="arrival" />
        <span className={checked ? 'live' : 'dim'}>{checked ? 'Checking' : 'Idle'}</span>
        <span className="label">{NAMES.check}</span>
      </div>
    ),
    you: (
      <button
        type="button"
        className={`node you ${waiting.length ? 'calls' : ''}`}
        disabled={!waiting.length}
        aria-label={waiting.length ? `Review ${waiting.length}: open ${waiting[0]!.title}` : 'Review: nothing waiting'}
        onClick={() => onOpenTask(waiting[0]!.id)}
      >
        <Moving trip={trips['at-you']} className="arrival" />
        <Count stop="you" />
      </button>
    ),
    done: (
      <div className="node small">
        <Moving trip={trips['at-done']} className="arrival" />
        <Count stop="done" />
      </div>
    ),
  }

  return (
    <section className={`flow ${state.checksWork ? '' : 'unchecked'}`} aria-label="Live progress">
      <p className="sr-only" role="status">{news}</p>
      <ol>
        {stops.map((stop, i) => (
          <li key={stop}>
            {nodes[stop]}
            {i < stops.length - 1 && (
              <span className="link" aria-hidden="true">
                <Moving trip={trips[stop]} className="trip" />
              </span>
            )}
          </li>
        ))}
      </ol>
      <div className="back">
        <Moving trip={trips.back} className="trip" />
        <button type="button" onClick={onOpenLessons} aria-label={`Lessons: ${kept} kept, ${proposed} to review`}>
          Lessons <span className="dim num">{kept} kept</span>
          {proposed > 0 && <strong className="num">{proposed} to review</strong>}
        </button>
      </div>
    </section>
  )
}

type AgentProps = { task: TaskSummary | undefined; next: TaskSummary | undefined; arrival: ReactNode; onOpen: (id: number) => void }

function AgentNode({ task, next, arrival, onOpen }: AgentProps) {
  if (!task && !next)
    return (
      <div className="node agent">
        {arrival}
        <span>Nothing is running</span>
        <span className="label">Add a task, and each step its agent takes is drawn here as it happens.</span>
      </div>
    )
  if (!task)
    return (
      <button type="button" className="node agent" onClick={() => onOpen(next!.id)}>
        {arrival}
        <span className="label">Nothing is running. Next in the list:</span>
        <span className="row">
          <strong className="grow">{next!.title}</strong>
        </span>
      </button>
    )
  return (
    <button type="button" className="node agent" onClick={() => onOpen(task.id)}>
      {arrival}
      <span className="row">
        <strong>{task.title}</strong>
        <span className="now grow">
          {task.checking ? 'A second agent is checking the changes' : task.activity && `${task.activity.label}: ${task.activity.text}`}
        </span>
        {task.startedAt && <Elapsed since={task.startedAt} />}
      </span>
      <Steps key={task.id} steps={task.steps} />
    </button>
  )
}
