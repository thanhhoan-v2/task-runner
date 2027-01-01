# Change the board

1. Read `docs/design-system.md`, and skim "Styles" in `references/gotchas.md`.
2. Look for an existing class in `ui/style.css` or component before adding one. Dropdowns, menus and popovers come from shadcn/ui: run `pnpm dlx shadcn@latest docs <name>`, read the page it links, then `add` it.
3. Make the change. New values go in `ui/tokens.css` and in the design system's table.
4. Run `pnpm check` and `pnpm test:e2e`. Add a browser test only for a new action, not for looks.
5. Look at it. Write a throwaway script outside the repo or in an untracked file that starts `startServer` with `createSandbox()` from `test/helpers.ts` on a free port, fills it through the fake agent, and takes Playwright screenshots. Cover:
   - 1440px and 375px wide, light and dark, with no sideways scroll
   - long titles, Korean text and a long path
   - the states you touched: empty, running, failed, no changes, several repos
6. Delete the script and update `docs/design-system.md` if a rule changed.

`pnpm build` replaces the files a running board serves, so a page refresh shows UI changes. Changes in `src/` need the board restarted; check that no task is running first.
