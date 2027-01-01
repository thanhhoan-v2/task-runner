import { mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'

export type TaskStatus = 'todo' | 'running' | 'review' | 'failed' | 'done'

export type Task = { id: number; title: string; details: string; status: TaskStatus; created_at: string }

export type Run = {
  id: number
  task_id: number
  pid: number | null
  branch: string | null
  base_commit: string | null
  worktree: string | null
  log_path: string | null
  session_id: string | null
  cost_usd: number | null
  result: string | null
  error: string | null
  started_at: string
  finished_at: string | null
}

type RunFields = Partial<Omit<Run, 'id' | 'task_id' | 'started_at'>>

const SCHEMA = `
  CREATE TABLE IF NOT EXISTS tasks (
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
  );
`

export class Store {
  private db: DatabaseSync

  constructor(home: string) {
    mkdirSync(home, { recursive: true })
    this.db = new DatabaseSync(join(home, 'tasks.db'))
    this.db.exec('PRAGMA journal_mode = WAL; PRAGMA busy_timeout = 5000; PRAGMA foreign_keys = ON;')
    this.db.exec(SCHEMA)
  }

  addTask(title: string, details = ''): Task {
    if (!title.trim()) throw new Error('A task needs a title')
    return this.db
      .prepare('INSERT INTO tasks (title, details, created_at) VALUES (?, ?, ?) RETURNING *')
      .get(title.trim(), details, new Date().toISOString()) as Task
  }

  tasks(): Task[] {
    return this.db.prepare('SELECT * FROM tasks ORDER BY id').all() as Task[]
  }

  task(id: number): Task | undefined {
    return this.db.prepare('SELECT * FROM tasks WHERE id = ?').get(id) as Task | undefined
  }

  latestRun(taskId: number): Run | undefined {
    return this.db.prepare('SELECT * FROM runs WHERE task_id = ? ORDER BY id DESC LIMIT 1').get(taskId) as
      | Run
      | undefined
  }

  claim(id?: number): { task: Task; run: Run } | undefined {
    this.db.exec('BEGIN IMMEDIATE')
    try {
      const running = this.db.prepare("SELECT id FROM tasks WHERE status = 'running'").get() as { id: number } | undefined
      if (running) throw new Error(`Task ${running.id} is already running`)
      const task = this.db
        .prepare(
          `UPDATE tasks SET status = 'running'
           WHERE id = (SELECT id FROM tasks WHERE status = 'todo' AND (?1 IS NULL OR id = ?1) ORDER BY id LIMIT 1)
           RETURNING *`,
        )
        .get(id ?? null) as Task | undefined
      const run =
        task &&
        (this.db
          .prepare('INSERT INTO runs (task_id, started_at) VALUES (?, ?) RETURNING *')
          .get(task.id, new Date().toISOString()) as Run)
      this.db.exec('COMMIT')
      return task && run && { task, run }
    } catch (error) {
      this.db.exec('ROLLBACK')
      throw error
    }
  }

  updateRun(id: number, fields: RunFields): void {
    const keys = Object.keys(fields) as (keyof RunFields)[]
    this.db
      .prepare(`UPDATE runs SET ${keys.map((k) => `${k} = ?`).join(', ')} WHERE id = ?`)
      .run(...keys.map((k) => fields[k] ?? null), id)
  }

  finish(run: Run, status: 'review' | 'failed', fields: RunFields): void {
    this.db.exec('BEGIN IMMEDIATE')
    try {
      this.updateRun(run.id, { ...fields, finished_at: new Date().toISOString() })
      this.db.prepare('UPDATE tasks SET status = ? WHERE id = ?').run(status, run.task_id)
      this.db.exec('COMMIT')
    } catch (error) {
      this.db.exec('ROLLBACK')
      throw error
    }
  }

  close(): void {
    this.db.close()
  }
}
