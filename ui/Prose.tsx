import Markdown, { type Components } from 'react-markdown'
import remarkGfm from 'remark-gfm'

const components: Components = {
  h1: ({ children }) => <h4>{children}</h4>,
  h2: ({ children }) => <h4>{children}</h4>,
  h3: ({ children }) => <h4>{children}</h4>,
  a: ({ href, children }) => (
    <a href={href} target="_blank" rel="noreferrer">
      {children}
    </a>
  ),
  table: ({ children }) => (
    <div className="table">
      <table>{children}</table>
    </div>
  ),
}

// Images are left out so agent text cannot make the page load remote files.
export const Prose = ({ text }: { text: string }) => (
  <div className="markdown">
    <Markdown remarkPlugins={[remarkGfm]} disallowedElements={['img']} components={components}>
      {text}
    </Markdown>
  </div>
)
