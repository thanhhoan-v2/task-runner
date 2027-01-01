import type { RepoInfo } from '../src/repos.ts'

type Props = { repos: RepoInfo[]; recent: string[]; value: string; onChange: (path: string) => void }

const Options = ({ label, repos }: { label: string; repos: RepoInfo[] }) =>
  repos.length ? (
    <optgroup label={label}>
      {repos.map((r) => (
        <option key={r.path} value={r.path}>
          {r.name}
        </option>
      ))}
    </optgroup>
  ) : null

export function RepoSelect({ repos, recent, value, onChange }: Props) {
  const selected = repos.find((r) => r.path === value)
  const groups = [...new Set(repos.map((r) => r.group))]
  const isRecent = (r: RepoInfo) => recent.includes(r.path)
  return (
    <>
      <label htmlFor="repo">Repo</label>
      <select id="repo" value={value} onChange={(e) => onChange(e.target.value)} aria-describedby="repo-hint">
        <Options label="Recent" repos={recent.flatMap((path) => repos.find((r) => r.path === path) ?? [])} />
        {groups.map((group) => (
          <Options key={group} label={group} repos={repos.filter((r) => r.group === group && !isRecent(r))} />
        ))}
      </select>
      {selected && (
        <p id="repo-hint" className="hint">
          Starts from <span className="mono">{selected.branch ?? 'the current commit'}</span>.{' '}
          {selected.allowedCommands.length === 0 && 'Agents can edit and commit here, but not run checks.'}
        </p>
      )}
    </>
  )
}
