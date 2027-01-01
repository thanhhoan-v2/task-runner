# Change the runner

1. Read `docs/architecture.md`, above all "Safety rules", and "Claude Code" and "Git" in `references/gotchas.md`.
2. Write the test first in `test/`. `createSandbox()` gives a temporary repo, and a keyword in the task title picks what `test/fake-claude.mjs` does (`COMMIT`, `NO-CHANGE`, `CRASH`, `HANG`, ...). Check that no new keyword contains an existing one.
3. Make the change and run `pnpm check`. A database change is a new entry at the end of `MIGRATIONS` in `src/store.ts`; never edit an existing entry, because real databases have already run it.
4. If you changed the `claude` arguments, permissions or event parsing, also run it for real, because the fake cannot catch a wrong flag. See below.
5. Update `docs/architecture.md`.

## Try it with real Claude

This uses the user's subscription, so keep the task tiny.

```bash
T=$(mktemp -d) && mkdir "$T/home" && git init -q -b main "$T/repo"
printf '# Demo\n\nTeh start.\n' > "$T/repo/README.md"
git -C "$T/repo" add -A && git -C "$T/repo" commit -qm 'docs: first'
echo "{\"repo\": \"$T/repo\", \"maxBudgetUsd\": 1}" > "$T/home/config.json"
export TASK_RUNNER_HOME="$T/home"
pnpm start add "Fix the typo in README.md"
pnpm start run
```

For a permission change, have the task also try what must be refused: writing outside the worktree, `git push`, `curl`. Check the files yourself; do not rely on the agent's report.

## Debug a task

1. `pnpm start show <id>` prints the error, cost, worktree and log path.
2. The log has one JSON event per line. Refused tools are in the last one:

   ```bash
   jq -c 'select(.type == "result") | {subtype, total_cost_usd, permission_denials}' <log>
   ```
3. Common causes: a check command missing from `allowedCommands`, a failing `setup`, work the user has not committed (agents start from the last commit), or a task too vague to act on.
4. Read `tasks.db` if needed, but never edit it while the board is running.
