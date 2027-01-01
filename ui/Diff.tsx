const MAX_LINES = 4000

const kindOf = (line: string) =>
  line.startsWith('@@') ? 'hunk' : line.startsWith('+') ? 'plus' : line.startsWith('-') ? 'minus' : ''

function parseFile(chunk: string) {
  const lines = chunk.replace(/\n$/, '').split('\n')
  const firstHunk = lines.findIndex((l) => l.startsWith('@@'))
  const header = firstHunk === -1 ? lines : lines.slice(0, firstHunk)
  const body = firstHunk === -1 ? [] : lines.slice(firstHunk)
  const find = (prefix: string) => header.find((l) => l.startsWith(prefix))?.slice(prefix.length)
  const label = header.some((l) => l.startsWith('new file'))
    ? 'New'
    : header.some((l) => l.startsWith('deleted file'))
      ? 'Deleted'
      : ''
  const name = find('+++ b/') ?? find('rename to ') ?? find('--- a/') ?? lines[0]!.replace(/^diff --git a\/.* b\//, '')
  return { name: name.replace(/\t$/, ''), label, body }
}

export function Diff({ text }: { text: string }) {
  if (!text) return <p className="dim">No files changed.</p>
  const files = text.split(/^(?=diff --git )/m).map(parseFile)
  return (
    <div className="diff">
      {files.map((file, i) => (
        <section key={i}>
          <h4>
            <span>{file.name}</span>
            {file.label && <span className="dim">{file.label}</span>}
            <span className="grow" />
            <span className="plus-count num">+{file.body.filter((l) => l.startsWith('+')).length}</span>
            <span className="minus-count num">-{file.body.filter((l) => l.startsWith('-')).length}</span>
          </h4>
          <pre tabIndex={0} aria-label={`Changes in ${file.name}`}>
            <code>
              {file.body.slice(0, MAX_LINES).map((line, n) => (
                <span key={n} className={kindOf(line)}>
                  {line || ' '}
                </span>
              ))}
              {file.body.length > MAX_LINES && <span className="hunk">{file.body.length - MAX_LINES} more lines not shown</span>}
              {file.body.length === 0 && <span className="hunk">No text changes to show</span>}
            </code>
          </pre>
        </section>
      ))}
    </div>
  )
}
