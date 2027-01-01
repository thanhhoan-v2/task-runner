import type { Lesson } from '../src/store.ts'
import { LessonItem } from './LessonItem.tsx'
import { Panel } from './Panel.tsx'

const nameOf = (repo: string) => repo.split('/').pop()

export function LessonsPanel({ lessons, onClose }: { lessons: Lesson[]; onClose: () => void }) {
  const proposed = lessons.filter((l) => l.status === 'proposed')
  const kept = Map.groupBy(
    lessons.filter((l) => l.status === 'active'),
    (l) => l.repo,
  )
  return (
    <Panel titleId="lessons-title" onClose={onClose}>
      {(close) => (
        <div className="panel-body">
          <header>
            <div>
              <h2 id="lessons-title">Lessons</h2>
              <p className="dim">Agents get the kept lessons of a repo with every task there.</p>
            </div>
            <button type="button" onClick={close}>
              Close
            </button>
          </header>
          <div className="scroll">
            {!lessons.length && (
              <p className="empty">
                Nothing yet. Send a task back with a note and choose to remember it, or approve a task you corrected and a lesson may be suggested here.
              </p>
            )}
            {proposed.length > 0 && (
              <section>
                <h3>Suggested from your notes</h3>
                <ul className="lessons">
                  {proposed.map((l) => (
                    <LessonItem key={l.id} lesson={l} />
                  ))}
                </ul>
              </section>
            )}
            {[...kept].map(([repo, list]) => (
              <section key={repo}>
                <h3 title={repo}>Kept for {nameOf(repo)}</h3>
                <ul className="lessons">
                  {list.map((l) => (
                    <LessonItem key={l.id} lesson={l} />
                  ))}
                </ul>
              </section>
            ))}
          </div>
        </div>
      )}
    </Panel>
  )
}
