# Design system

Black, white and grey, in light and dark, following the system theme. Color only reports status. `ui/tokens.css` holds every value; `pnpm check:tokens` rejects raw ones elsewhere. Change a rule here and in the code together.

## Principles

1. **Review is the point.** What needs the user's decision is the most visible thing on the page.
2. **One primary button per view.** It is the action the user most likely wants: when an agent changed nothing, that is replying, not marking as done.
3. **Edges, not shadows.** One-pixel borders separate surfaces. Only floating layers cast a shadow.
4. **Say what happened.** Cards show the outcome, such as "2 files", "No changes" or "Failed", so the user can skip opening them.

## Tokens

| Group | Tokens | Use |
|---|---|---|
| Surfaces | `--bg`, `--surface`, `--subtle`, `--hover` | Page, cards and panel, headers inside blocks, hover and inline code |
| Text | `--text`, `--text-2` | Main text, secondary text |
| Lines | `--border`, `--control` | Separators and cards, edges of things you can type in or open |
| Status | `--error`, `--success` | Failures and removed lines, live dot and added lines |
| Diff | `--plus-bg`, `--minus-bg` | Diff line backgrounds |
| Overlay | `--scrim` | Behind the task panel |
| Type | `--fs-xs` 12, `--fs-sm` 13, `--fs-md` 14, `--fs-lg` 16, `--fs-xl` 20 | Labels and code, activity, body, page title, task title |
| Weight | `--fw-regular`, `--fw-medium`, `--fw-semibold` | Body, titles and buttons, page and task title |
| Radius | `--r-code` 4, `--r-control` 6, `--r-block` 8, `--r-card` 10, `--r-pill` | Inline code, controls, diff and code blocks, cards, switch |
| Motion | `--dur-press` 100ms, `--dur-fast` 150ms, `--dur-panel` 180ms, `--dur-trip` 600ms | Press, hover and switch, panel, one move in the diagram |
| Diagram | `--flow-link`, `--flow-stop`, `--flow-review` | Widths of its links and boxes, which shrink with the window |

Text needs 4.5:1 contrast and control edges 3:1, in both themes. Spacing stays in plain pixels, in steps of 2 or 4.

The `@theme` block in `ui/tokens.css` maps shadcn/ui's color names to these tokens. Theme a shadcn component there, not in its file.

## Type

Geist for text and Geist Mono for code, branches and diffs. Pretendard, when installed, covers Korean. Numbers use tabular figures (`.num`). Sentence case everywhere.

## Components

- **Board:** four columns that scroll on their own. Below 900px they stack and the page scrolls.
- **Diagram:** `Flow.tsx`, above the board. Tasks travel To do, Running, Check, Review, Done; the way back runs through Lessons. Review turns solid when something waits, and is the only filled thing on the board. Below 900px only Running, Review and Lessons stay.
- **Steps:** `Steps.tsx` draws one bar per agent step. Height tells the kind, edits are solid, and refused steps are red and float off the line. The legend below gives the counts.
- **Activity:** `Log.tsx`. What the agent says is body text; each step is one grey line in plain words with its bar from the diagram. The command and any error output are folded under the line, and problems say "Refused" or "Failed".
- **Lessons:** a panel like the task panel. Suggestions come first, then kept lessons by repo.
- **Card:** the whole card opens the task. `Run` sits above that click area and only appears on waiting tasks. Review cards have a stronger edge.
- **Task panel:** a native `<dialog>` on the right, 860px at most. Header, scrolling content, and a footer with the actions.
- **Buttons:** `primary` is filled, the default has an edge, and `ghost` is plain text for Discard. At least 32px high, 44px on touch.
- **Repo picker:** shadcn/ui Combobox with search, recent repos first.
- **Agent text:** `Prose.tsx` renders Markdown. Text the user wrote is shown as typed.
- **Diff:** one foldable block per file, with a sideways scroll for long lines. Files over 400 lines start folded and say how long they are.

## States

- Disabled: 45% opacity, with a `title` when the reason is not obvious.
- Focus: a 2px outline in `--text`. Never remove it without a replacement.
- Empty columns say what will appear there.
- Errors appear next to the action that failed and say how to fix it.

## Motion

Only `transform`, `opacity` and background color, ease-out. Nothing animates on page load. In the diagram, movement means something happened: a dot travels when a task moves, its new place flashes, and a new step grows from the line. `prefers-reduced-motion` turns movement off and keeps the flash.

## Words

Buttons name the action and its target: "Approve and merge into main", not "Confirm". No exclamation marks, emoji or jargon such as "worktree" on the board itself, except in an error that needs the path.
