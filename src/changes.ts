import { basename } from 'node:path'
import { countChangedFiles, diff } from './git.ts'
import type { Checkout, Run, Task } from './store.ts'

const rangeOf = ({ merged, base, branch }: Checkout) => (merged ? ([`${merged}^`, merged] as const) : ([base, branch] as const))

export async function diffOf(task: Task, { checkouts }: Run): Promise<string> {
  const shown = task.status === 'done' ? checkouts.filter((c) => c.merged) : checkouts
  const folder = (c: Checkout) => (checkouts.length > 1 ? `${basename(c.repo)}/` : '')
  return (await Promise.all(shown.map((c) => diff(c.repo, ...rangeOf(c), folder(c))))).join('')
}

export const countFiles = (checkouts: Checkout[]) =>
  Promise.all(checkouts.map(async (c) => ({ repo: c.repo, files: await countChangedFiles(c.repo, ...rangeOf(c)) })))
