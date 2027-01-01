# AGENTS.md

A local web board that runs Claude Code on a to-do list. Each task runs in its own git worktree and waits for review; approving it adds one commit to the repo's current branch.

This repo is public. Keep employer names, real repo names, home paths and task content out of code, tests, docs and commit messages.

## Read first

- `docs/architecture.md`: how a task moves through the code, what is stored, and the rules that keep the user's repos safe. Read before changing `src/`.
- `docs/design-system.md`: every visual rule. Read before changing `ui/`.
- `.claude/skills/task-runner`: workflows for board and runner changes, plus known traps. Also `/task-runner:ui`, `/task-runner:runner` and `/task-runner:learn`.

## Commands

| Command | What it does |
|---|---|
| `pnpm board` | Build the page and serve the board on http://localhost:4180 (`TASK_RUNNER_PORT` changes it) |
| `pnpm start` | The same tasks from the terminal: `add`, `list`, `run`, `show` |
| `pnpm check` | Types, design tokens and unit tests. Run after every change |
| `pnpm test:e2e` | Browser tests with a fake `claude`; needs Google Chrome. Run after any `ui/` or `src/server.ts` change |
| `pnpm check:tokens` | Design token check alone |

Node 24 or later runs the TypeScript in `src/` directly, so imports end in `.ts` and there is no server build step. Use pnpm only.

## Layout

| Path | What |
|---|---|
| `src/` | Server, runner, storage, git and CLI. No framework |
| `ui/` | React board built by Vite. `ui/components/ui/` comes from shadcn/ui |
| `ui/tokens.css` | The only file with raw colors, sizes, radii and durations |
| `test/` | Vitest, with a temporary git repo and `test/fake-claude.mjs` |
| `e2e/` | Playwright |
| `scripts/hooks/` | Claude Code hooks, wired in `.claude/settings.json` |

The user's data is outside the repo in `~/.task-runner` (`TASK_RUNNER_HOME` changes it): `config.json`, `tasks.db`, `logs/`, `worktrees/`. Never point a test or experiment at it.

## Rules

- Never weaken what protects the user's repos or limits agents: see "Safety rules" in `docs/architecture.md`. A change there needs a test that fails without it.
- Tests assert what a user would see: task status, files, commits, responses. Never call the real `claude` from a test.
- Parse outside data once where it enters, then trust the types.
- Throw `UserError` for problems the user can fix, and say how. Anything else is a bug and returns a 500.
- Dropdowns, menus and popovers use shadcn/ui (`pnpm dlx shadcn@latest add <name>`).
- Comments only for a reason the code cannot show, in one line.
- Commits: `type(scope): summary`, then bullets. No AI attribution.

## When you change something, update

| Change | Also update |
|---|---|
| Task states, storage, API routes, config keys, agent permissions | `docs/architecture.md` |
| A token, component look, state or breakpoint | `docs/design-system.md` |
| A command or folder | This file |
| A trap that cost time to find | `.claude/skills/task-runner/references/gotchas.md` |

## Hooks

- After each edit, `check-edit.mjs` runs the token check on `ui/` files and rejects home paths.
- Before Claude stops, `check-stop.mjs` runs `pnpm check` when there are uncommitted code changes. It blocks once, and skips changes that already passed.
