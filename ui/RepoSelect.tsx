import type { RepoInfo } from '../src/repos.ts'
import { Button } from '@/components/ui/button'
import {
  Combobox,
  ComboboxCollection,
  ComboboxContent,
  ComboboxEmpty,
  ComboboxGroup,
  ComboboxInput,
  ComboboxItem,
  ComboboxLabel,
  ComboboxList,
  ComboboxTrigger,
} from '@/components/ui/combobox'

type Props = { repos: RepoInfo[]; recent: string[]; value: string; onChange: (path: string) => void }
type Group = { value: string; items: RepoInfo[] }

function groupRepos(repos: RepoInfo[], recent: string[]): Group[] {
  const others = repos.filter((r) => !recent.includes(r.path))
  return [
    { value: 'Recent', items: recent.flatMap((path) => repos.find((r) => r.path === path) ?? []) },
    ...[...new Set(others.map((r) => r.group))].map((group) => ({ value: group, items: others.filter((r) => r.group === group) })),
  ].filter((g) => g.items.length > 0)
}

export function RepoSelect({ repos, recent, value, onChange }: Props) {
  const selected = repos.find((r) => r.path === value) ?? null
  return (
    <>
      <span id="repo-label" className="label">
        Repo
      </span>
      <Combobox
        items={groupRepos(repos, recent)}
        value={selected}
        onValueChange={(repo) => repo && onChange(repo.path)}
        itemToStringLabel={(repo) => repo.name}
        isItemEqualToValue={(a, b) => a.path === b.path}
        autoHighlight
      >
        <ComboboxTrigger
          aria-labelledby="repo-label repo-value"
          aria-describedby="repo-hint"
          render={<Button variant="outline" className="h-9 w-full justify-between border-(--control) font-normal dark:border-(--control)" />}
        >
          <span id="repo-value" className="truncate">
            {selected?.name ?? 'Choose a repo'}
          </span>
        </ComboboxTrigger>
        <ComboboxContent className="min-w-(--anchor-width)">
          <ComboboxInput showTrigger={false} placeholder="Search repos" aria-label="Search repos" />
          <ComboboxEmpty>No repo matches.</ComboboxEmpty>
          <ComboboxList>
            {(group: Group) => (
              <ComboboxGroup key={group.value} items={group.items}>
                <ComboboxLabel>{group.value}</ComboboxLabel>
                <ComboboxCollection>
                  {(repo: RepoInfo) => (
                    <ComboboxItem key={repo.path} value={repo}>
                      <span className="truncate">{repo.name}</span>
                    </ComboboxItem>
                  )}
                </ComboboxCollection>
              </ComboboxGroup>
            )}
          </ComboboxList>
        </ComboboxContent>
      </Combobox>
      {selected && (
        <p id="repo-hint" className="hint">
          {selected.repoCount > 1 ? (
            'For work that touches several repos. Each starts from its current branch.'
          ) : (
            <>
              Starts from <span className="mono">{selected.branch ?? 'the current commit'}</span>.
            </>
          )}{' '}
          {selected.allowedCommands.length === 0 && 'Agents can edit and commit here, but not run checks.'}
        </p>
      )}
    </>
  )
}
