# Architecture

One Node process serves the page, the API and the agents. It listens on 127.0.0.1 only. There is no scheduler agent: the list order decides what runs next. Two helper agents, which can change nothing, check finished work and suggest lessons.

## A task from start to finish

```mermaid
flowchart TD
  A[To do] -->|start| B[Running]
  B -->|agent succeeds| C[Review]
  B -->|error, stop, crash| D[Failed]
  C -->|approve| E[Done]
  C -->|send back with note| A
  D -->|try again| A
```

1. `Store.claim` marks the task running and adds a run. A unique index allows one running task at a time.
2. `runner.ts` creates a worktree on branch `task-runner/task-<id>-run-<id>` from the repo's current commit, then runs the repo's `setup` command.
3. `agent.ts` starts `claude --print` in the worktree, writes every event to a log file and reads the cost and answer from the `result` event.
4. Uncommitted files are committed. If anything changed, `review.ts` has a second agent check it, while the task still counts as running. Then the task goes to Review, also when the check fails or is skipped.
5. Approve squashes the branch into one commit. Send back resumes the same Claude session in the same worktree, with the note as the prompt.
6. After approving a task that had notes, `learn.ts` asks for at most two lessons in the background. Approval does not wait for it, and a failure is only logged.

A task for a workspace folder gets one worktree per git repo directly inside that folder, and the agent starts in their parent directory. A single-repo task is the same thing with one checkout.

## Lessons

A lesson is one instruction for every later task with the same repo or workspace folder. It is added to the agent's system prompt.

- **Saved by the user** with a note, or **proposed** by the lesson agent. A proposed lesson reaches no agent until the user keeps it, so a wrong guess cannot steer later runs.
- Dismissed and deleted lessons stay in the table as `dismissed`, so they are not proposed again.
- When the check finds a broken lesson, its `broken` count goes up. From two, the board offers a task that turns the lesson into a lint rule, type or test.
- Lessons stay in `tasks.db`, never in the user's repos. They outlive the task they came from.

## Files

| File | Owns |
|---|---|
| `src/server.ts` | HTTP routes, live updates, own-page check |
| `src/board.ts` | What the page sees, start and stop, running the whole list |
| `src/runner.ts` | Worktree lifecycle, approve, send back, discard, recovery |
| `src/agent.ts` | The `claude` command line, permissions, event parsing |
| `src/review.ts`, `src/learn.ts` | Checking finished work, proposing lessons |
| `src/git.ts` | Every git command |
| `src/changes.ts` | Diffs and file counts across a run's checkouts |
| `src/store.ts` | SQLite schema, migrations and queries |
| `src/config.ts`, `src/repos.ts` | Config parsing, finding repos |
| `src/log.ts`, `src/steps.ts` | Agent log to readable activity and to the steps in the diagram |
| `src/processes.ts` | Whether a recorded process is still the same one |
| `ui/api.ts` | Requests and live updates in the page |

## Storage

`tasks.db` has three tables. `tasks` holds the title, details, repo path, status, position and the note waiting to be sent. `runs` has one row per attempt: runner process, agent PID, session, cost, answer, error, log path and `checkouts`, a JSON list of `{ repo, path, branch, base, merged }`. `review` holds `{ findings }` or `{ error }`, and `extra_cost_usd` what the two helper agents cost. `lessons` holds the text, repo, status, source task and `broken` count.

Cost is a running total per Claude session. `totalCost` takes the highest value per session, adds the sessions up, and adds `extra_cost_usd`.

## Config

`~/.task-runner/config.json`, read once at start:

```json
{
  "repo": "~/code/app",
  "model": "claude-sonnet-5-6",
  "review": true,
  "reviewModel": "claude-sonnet-5-6",
  "maxBudgetUsd": 3,
  "repoFolders": ["~/code"],
  "workspaces": ["~/code/shop"],
  "repos": {
    "~/code/app": {
      "setup": "pnpm install --frozen-lockfile",
      "allowedCommands": ["pnpm typecheck *", "pnpm test *"]
    }
  }
}
```

Only `repo`, the default choice, is required. `review` turns the second agent's check on or off and is on by default. `reviewModel`, by default the same as `model`, is used for the check and for lessons. `maxBudgetUsd` caps each agent call separately. `repoFolders` are searched three levels deep. `workspaces` are folders whose repos can be changed together. A repo without `allowedCommands` can be edited and committed to, but its agents cannot run checks.

## API

| Route | Purpose |
|---|---|
| `GET /api/state` | All tasks, and whether the list is running |
| `GET /api/repos` | Choices for the repo picker |
| `GET /api/tasks/:id` | Runs, diff and activity of one task |
| `GET /api/events` | Server-sent "something changed"; the page then fetches again |
| `POST /api/tasks` | Add a task |
| `POST /api/auto-run` | Run the whole list on or off |
| `POST /api/tasks/:id/<action>` | `start`, `stop`, `approve`, `send-back`, `top`, `edit`, `discard` |
| `POST /api/lessons/:id/<action>` | `keep` (with the text), `dismiss`, `enforce` |

A problem the user can fix returns 409 with `{ "error": "..." }`.

## Safety rules

The user's repos:

- Work happens in worktrees under `~/.task-runner`, never in the user's checkout.
- Approve builds the commit with `merge-tree` and `commit-tree`, then fast-forwards. A normal merge would sweep up whatever the user has staged.
- Approve refuses when a file it changes has uncommitted edits, when newer commits conflict, or when the worktree is dirty.
- With several repos, every repo is checked before any is changed.
- Nothing is pushed.

Agents:

- `--permission-mode dontAsk` with an explicit allow list: edits inside the worktree, local git commands and the repo's `allowedCommands`. Everything else is refused.
- `git diff`, `git log` and `git show` are blocked with `--output`, which writes to any path. `git grep` is not allowed because `-O` starts a program.
- The helper agents get no Bash and no edit tools: the check can read files, the lesson agent has no tools at all.
- `--setting-sources project` leaves out the user's own settings, which may allow far more. That also drops the user's hooks and commit attribution setting, so `--settings` turns attribution off again.
- `--strict-mcp-config` starts no MCP servers, and `--max-budget-usd` caps each run.
- An allowed test command runs code the agent can edit. The allow list does not contain that code.

The board:

- Requests need a localhost `Host` and, when there is an `Origin`, the board's own. Writes must be JSON. Otherwise any website could start agents.
- Agent text is rendered as Markdown without HTML or images.

## Recovery

Each run records the runner's PID and start time. When the board starts or a task is claimed, a running task whose runner is gone becomes Failed, and its agent is stopped if it is still alive. Trying again resumes the session when its worktree still exists.
