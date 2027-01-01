import { mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { UserError } from './errors.ts'

export type TaskStatus = 'todo' | 'running' | 'review' | 'failed' | 'done'

export type Task = {
  id: number
  repo: string
  title: string
  details: string
  status: TaskStatus
  note: string | null
  created_at: string
}

export type Checkout = { repo: string; path: string; branch: string; base: string; merged: string | null }

export type Finding = { text: string; lesson: number | null }
export type Review = { findings: Finding[] } | { error: string }

export type Lesson = {
  id: number
  repo: string
  text: string
  status: 'proposed' | 'active'
  task_id: number
  task_title: string
  broken: number
  created_at: string
}

export type Run = {
  id: number
  task_id: number
  note: string | null
  runner: string | null
  pid: number | null
  worktree: string | null
  checkouts: Checkout[]
  log_path: string | null
  session_id: string | null
  cost_usd: number | null
  extra_cost_usd: number | null
  review: Review | null
  result: string | null
  error: string | null
  started_at: string
  finished_at: string | null
}

export type Claimed = { task: Task; run: Run }

type RunFields = Partial<Omit<Run, 'id' | 'task_id' | 'started_at'>>

const MIGRATIONS: ((db: DatabaseSync, defaultRepo: string) => void)[] = [
  (db) => db.exec(`CREATE TABLE IF NOT EXISTS tasks (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    title TEXT NOT NULL,
    details TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'todo' CHECK (status IN ('todo', 'running', 'review', 'failed', 'done')),
    created_at TEXT NOT NULL
  );
  CREATE UNIQUE INDEX IF NOT EXISTS one_running_task ON tasks (status) WHERE status = 'running';
  CREATE TABLE IF NOT EXISTS runs (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    task_id INTEGER NOT NULL REFERENCES tasks (id),
    pid INTEGER, branch TEXT, base_commit TEXT, worktree TEXT, log_path TEXT,
    session_id TEXT, cost_usd REAL, result TEXT, error TEXT,
    started_at TEXT NOT NULL, finished_at TEXT
  );`),
  (db) => db.exec(`ALTER TABLE tasks ADD COLUMN position INTEGER NOT NULL DEFAULT 0;
  ALTER TABLE tasks ADD COLUMN note TEXT;
  ALTER TABLE tasks ADD COLUMN merge_commit TEXT;
  ALTER TABLE runs ADD COLUMN note TEXT;
  ALTER TABLE runs ADD COLUMN runner TEXT;`),
  (db, defaultRepo) => {
    db.exec('ALTER TABLE tasks ADD COLUMN repo TEXT')
    db.prepare('UPDATE tasks SET repo = ?').run(defaultRepo)
  },
  (db) => db.exec(`ALTER TABLE runs ADD COLUMN checkouts TEXT NOT NULL DEFAULT '[]';
  UPDATE runs SET checkouts = (
    SELECT json_array(json_object(
      'repo', tasks.repo, 'path', runs.worktree, 'branch', runs.branch, 'base', runs.base_commit, 'merged', tasks.merge_commit
    )) FROM tasks WHERE tasks.id = runs.task_id
  ) WHERE worktree IS NOT NULL;
  ALTER TABLE runs DROP COLUMN branch;
  ALTER TABLE runs DROP COLUMN base_commit;
  ALTER TABLE tasks DROP COLUMN merge_commit;`),
  (db) => db.exec(`ALTER TABLE runs ADD COLUMN review TEXT;
  ALTER TABLE runs ADD COLUMN extra_cost_usd REAL;
  CREATE TABLE lessons (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    repo TEXT NOT NULL,
    text TEXT NOT NULL,
    status TEXT NOT NULL CHECK (status IN ('proposed', 'active', 'dismissed')),
    task_id INTEGER NOT NULL,
    task_title TEXT NOT NULL,
    broken INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL,
    UNIQUE (repo, text)
  );`),
]

const toRun = (row: unknown): Run => {
  const run = row as Omit<Run, 'checkouts' | 'review'> & { checkouts: string; review: string | null }
  return { ...run, checkouts: JSON.parse(run.checkouts) as Checkout[], review: run.review ? (JSON.parse(run.review) as Review) : null }
}

export class Store {
  private db: DatabaseSync

  constructor(home: string, defaultRepo: string) {
    mkdirSync(home, { recursive: true })
    this.db = new DatabaseSync(join(home, 'tasks.db'))
    this.db.exec('PRAGMA journal_mode = WAL; PRAGMA busy_timeout = 5000; PRAGMA foreign_keys = ON;')
    this.transaction(() => {
      const { user_version: version } = this.db.prepare('PRAGMA user_version').get() as { user_version: number }
      for (const migrate of MIGRATIONS.slice(version)) migrate(this.db, defaultRepo)
      this.db.exec(`PRAGMA user_version = ${MIGRATIONS.length}`)    })
  }

  private transaction<T>(work: () => T): T {
    this.db.exec('BEGIN IMMEDIATE')
    try {
      const value = work()
      this.db.exec('COMMIT')
      return value
    } catch (error) {
      this.db.exec('ROLLBACK')
      throw error
    }
  }

  externalVersion(): number {
    return (this.db.prepare('PRAGMA data_version').get() as { data_version: number }).data_version
  }

  addTask(repo: string, title: string, details = ''): Task {
    if (!title.trim()) throw new UserError('A task needs a title')
    return this.db
      .prepare('INSERT INTO tasks (repo, title, details, created_at) VALUES (?, ?, ?, ?) RETURNING *')
      .get(repo, title.trim(), details.trim(), new Date().toISOString()) as Task
  }

  tasks(): Task[] {
    return this.db.prepare('SELECT * FROM tasks ORDER BY position, id').all() as Task[]
  }

  task(id: number): Task | undefined {
    return this.db.prepare('SELECT * FROM tasks WHERE id = ?').get(id) as Task | undefined
  }

  runs(taskId: number): Run[] {
    return this.db.prepare('SELECT * FROM runs WHERE task_id = ? ORDER BY id').all(taskId).map(toRun)
  }

  latestRun(taskId: number): Run | undefined {
    return this.runs(taskId).at(-1)
  }

  claim(runner: string, id?: number): Claimed | undefined {
    return this.transaction(() => {
      const running = this.db.prepare("SELECT id FROM tasks WHERE status = 'running'").get() as { id: number } | undefined
      if (running) throw new UserError(`Task ${running.id} is already running`)
      const next = this.db
        .prepare("SELECT * FROM tasks WHERE status = 'todo' AND (?1 IS NULL OR id = ?1) ORDER BY position, id LIMIT 1")
        .get(id ?? null) as Task | undefined
      if (!next) return undefined
      this.db.prepare("UPDATE tasks SET status = 'running', note = NULL WHERE id = ?").run(next.id)
      const run = toRun(
        this.db
          .prepare('INSERT INTO runs (task_id, note, runner, started_at) VALUES (?, ?, ?, ?) RETURNING *')
          .get(next.id, next.note, runner, new Date().toISOString()),
      )
      return { task: { ...next, status: 'running', note: null }, run }
    })
  }

  updateRun(id: number, fields: RunFields): void {
    const keys = Object.keys(fields) as (keyof RunFields)[]
    this.db
      .prepare(`UPDATE runs SET ${keys.map((k) => `${k} = ?`).join(', ')} WHERE id = ?`)
      .run(...keys.map((k) => {
        const value = fields[k] ?? null
        return typeof value === 'object' && value !== null ? JSON.stringify(value) : value
      }), id)
  }

  finish(run: Run, status: 'review' | 'failed', fields: RunFields): void {
    this.transaction(() => {
      this.updateRun(run.id, { ...fields, finished_at: new Date().toISOString() })
      this.db.prepare('UPDATE tasks SET status = ? WHERE id = ?').run(status, run.task_id)
    })
  }

  requeue(id: number, note: string | null): void {
    this.db
      .prepare(
        "UPDATE tasks SET status = 'todo', note = ?, position = (SELECT MIN(position) FROM tasks) - 1 WHERE id = ? AND status IN ('review', 'failed')",
      )
      .run(note, id)
  }

  editTask(id: number, title: string, details: string): void {
    if (!title.trim()) throw new UserError('A task needs a title')
    const { changes } = this.db
      .prepare(
        "UPDATE tasks SET title = ?, details = ? WHERE id = ? AND status = 'todo' AND NOT EXISTS (SELECT 1 FROM runs WHERE task_id = tasks.id)",
      )
      .run(title.trim(), details.trim(), id)
    if (!changes) throw new UserError('Only a task that has not started can be edited. Send it back with a note instead')
  }

  addExtraCost(runId: number, usd: number | null): void {
    this.db.prepare('UPDATE runs SET extra_cost_usd = COALESCE(extra_cost_usd, 0) + ? WHERE id = ?').run(usd ?? 0, runId)
  }

  lessons(): Lesson[] {
    return this.db.prepare("SELECT * FROM lessons WHERE status != 'dismissed' ORDER BY id").all() as Lesson[]
  }

  lessonsFor(repo: string): Lesson[] {
    return this.lessons().filter((l) => l.status === 'active' && l.repo === repo)
  }

  /** Every lesson text a repo has had, so a dismissed or deleted one is not proposed again. */
  knownLessons(repo: string): string[] {
    return this.db.prepare('SELECT text FROM lessons WHERE repo = ? ORDER BY id').all(repo).map((row) => String(row.text))
  }

  addLesson(task: Task, text: string): void {
    if (!text.trim()) throw new UserError('A lesson needs some text')
    this.db
      .prepare(
        `INSERT INTO lessons (repo, text, status, task_id, task_title, created_at) VALUES (?, ?, 'active', ?, ?, ?)
        ON CONFLICT (repo, text) DO UPDATE SET status = 'active'`,
      )
      .run(task.repo, text.trim(), task.id, task.title, new Date().toISOString())
  }

  proposeLesson(task: Task, text: string): void {
    this.db
      .prepare(
        `INSERT INTO lessons (repo, text, status, task_id, task_title, created_at) VALUES (?, ?, 'proposed', ?, ?, ?)
        ON CONFLICT (repo, text) DO NOTHING`,
      )
      .run(task.repo, text.trim(), task.id, task.title, new Date().toISOString())
  }

  lesson(id: number): Lesson {
    const lesson = this.lessons().find((l) => l.id === id)
    if (!lesson) throw new UserError('This lesson was already deleted')
    return lesson
  }

  keepLesson(id: number, text: string): void {
    const { repo } = this.lesson(id)
    if (!text.trim()) throw new UserError('A lesson needs some text')
    this.transaction(() => {
      this.db.prepare('DELETE FROM lessons WHERE repo = ? AND text = ? AND id != ?').run(repo, text.trim(), id)
      this.db.prepare("UPDATE lessons SET text = ?, status = 'active' WHERE id = ?").run(text.trim(), id)
    })
  }

  dismissLesson(id: number): void {
    this.db.prepare("UPDATE lessons SET status = 'dismissed' WHERE id = ?").run(id)
  }

  countBroken(id: number): void {
    this.db.prepare('UPDATE lessons SET broken = broken + 1 WHERE id = ?').run(id)
  }

  moveToTop(id: number): void {
    this.db.prepare('UPDATE tasks SET position = (SELECT MIN(position) FROM tasks) - 1 WHERE id = ?').run(id)
  }

  markDone(id: number): void {
    this.db.prepare("UPDATE tasks SET status = 'done' WHERE id = ?").run(id)
  }

  deleteTask(id: number): void {
    this.transaction(() => {
      this.db.prepare('DELETE FROM runs WHERE task_id = ?').run(id)
      this.db.prepare('DELETE FROM tasks WHERE id = ?').run(id)
    })
  }

  close(): void {
    this.db.close()
  }
}
