---
name: task-runner
description: How to change, test and debug this task board. Covers the web board in ui/ (layout, tokens, shadcn/ui, screenshots), the runner in src/ (worktrees, approve, agent permissions, claude command line, SQLite migrations), and traps already hit. Load for any code change in this repo, a task that is stuck or fails, or when running a /task-runner command.
argument-hint: "[--ui | --runner | --learn]"
---

# task-runner

What the code and `docs/` do not say: how to work on this repo and what went wrong before. If this skill disagrees with the code or `docs/`, they win; fix the skill in the same change.

## Router

Read only the row that matches.

| Task | Read |
|---|---|
| Change how the board looks or behaves | `workflows/ui.md` |
| Change running, approving, permissions, storage or the API | `workflows/runner.md` |
| A task is stuck, fails or costs too much | `workflows/runner.md`, "Debug a task" |
| Something behaves oddly | `references/gotchas.md` |
| Save what this session found out | `workflows/learn.md` |

`--ui`, `--runner` and `--learn` go straight to that workflow.
