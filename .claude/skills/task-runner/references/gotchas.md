# Gotchas

Each one happened while building this.

## Claude Code

- **Cost repeats after a resume.** `total_cost_usd` of a resumed session includes its earlier runs. Adding up runs counts them twice; use `totalCost`.
- **The process is not called `claude`.** `ps` and `pgrep` show its version number. Look for the worktree path in the full command instead.
- **Settings that are skipped take good ones along.** `--setting-sources project` also drops the user's "no attribution" setting, and agents began adding co-author lines. Pass such settings with `--settings`.
- **Variables leak in from a parent session.** A board started from Claude Code passes on `CLAUDE_CODE_*`, which loads the parent's plugins. `agentEnv` removes them.
- **`git status *` does not allow `git -C repo status`.** Each repo of a workspace needs its own `git -C <name> ...` rules.
- **This repo's hooks also run for task agents** working on this repo, possibly without `node_modules`. A hook must pass quietly when it cannot run.
- **Agents cannot ask.** A vague task ends in Review with no changes and a question. That is a normal outcome, so the board treats it as a conversation.

- **Read-only git commands can write.** `git diff --output=<path>` wrote a file outside the worktree under an allow rule of `git diff *`. Look for such options before allowing a command.
- **Status text can outlive its moment.** While the second agent checks, the task is still `running`; use `checking` to tell them apart.

## Git

- **Worktrees start from the last commit**, so the user's uncommitted edits are missing there.
- **Staged work is easy to sweep up.** `git merge --squash` and `git commit` use the shared index. Keep approve on `merge-tree`, `commit-tree` and a fast-forward.
- **New worktrees have no dependencies.** That is what `setup` is for.
- **A linked worktree has a `.git` file, not a folder.** The repo search relies on this to skip them.

## Styles

- **Everything in `style.css` sits in `@layer components`.** Outside a layer, its element rules would beat Tailwind utilities and break shadcn/ui.
- **Element rules skip `[data-slot]`**, which marks shadcn/ui components.
- **Keep the root font size at 16px.** Body is 14px. Setting that on `:root` shrinks every shadcn/ui component.
- **shadcn's `input` color is also used as a fill.** It maps to `--border`; the picker sets its own stronger edge.
- **The shadcn CLI can miss packages.** After `add`, compare the new file's imports with `package.json`.
- **Vite warns about chunks over 500 kB.** Harmless for a page served from localhost.

## Tests

- **`pnpm test:e2e` rebuilds `dist/`**, which a running board serves. Finish with the code you want it to show.
- **Fake agent keywords match anywhere in the title.** `LEAVE-UNCOMMITTED` once ran the `COMMIT` case.
