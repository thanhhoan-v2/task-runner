import { readdirSync, readFileSync } from 'node:fs'
import { join, relative } from 'node:path'

const ROOT = join(import.meta.dirname, '..')
const UI = join(ROOT, 'ui')
const BREAKPOINT = '900px'

const errors = []
const report = (file, text, index, message) =>
  errors.push(`${relative(ROOT, file)}:${text.slice(0, index).split('\n').length}  ${message}`)

const tokensFile = join(UI, 'tokens.css')
const defined = new Set([...readFileSync(tokensFile, 'utf8').matchAll(/(--[\w-]+)\s*:/g)].map((m) => m[1]))

const RULES = [
  { test: (_, v) => /#[0-9a-f]{3,8}\b|\b(?:rgba?|hsla?|oklch)\(/i.test(v), say: 'raw color, use a color token' },
  { test: (p, v) => p === 'font-size' && !/^(var\(--fs-|[\d.]+em$|inherit)/.test(v), say: 'use var(--fs-*)' },
  { test: (p, v) => p === 'font' && /\b\d+px|\b[1-9]00\b/.test(v), say: 'use var(--fs-*) and var(--fw-*) in the font shorthand' },
  { test: (p, v) => p === 'font-weight' && !/^(var\(--fw-|inherit)/.test(v), say: 'use var(--fw-*)' },
  { test: (p, v) => p === 'border-radius' && !/^(var\(--r-|50%$|0$|inherit$)/.test(v), say: 'use var(--r-*)' },
  { test: (p, v) => p === 'z-index' && !/^(0|auto)$/.test(v), say: 'avoid z-index, <dialog> and shadcn/ui handle stacking' },
  { test: (p, v) => /^(transition|animation)/.test(p) && !v.includes('infinite') && /(?<![\w-])[\d.]+m?s\b/.test(v), say: 'use var(--dur-*)' },
]

function checkCss(file) {
  const css = readFileSync(file, 'utf8')
  for (const m of css.matchAll(/(?<=[;{]\s*)([a-z-]+)\s*:\s*([^;{}]+)(?=[;}])/g)) {
    const [, property, value] = m
    for (const rule of RULES) if (rule.test(property, value.trim())) report(file, css, m.index, `${property}: ${value.trim()} (${rule.say})`)
  }
  for (const m of css.matchAll(/(?:max|min)-width:\s*(\d+px)\)/g))
    if (m[1] !== BREAKPOINT) report(file, css, m.index, `breakpoint ${m[1]} (use ${BREAKPOINT})`)
}

function checkVariables(file) {
  const text = readFileSync(file, 'utf8')
  for (const m of text.matchAll(/var\((--[\w-]+)/g)) if (!defined.has(m[1])) report(file, text, m.index, `${m[1]} is not in ui/tokens.css`)
}

function checkTsx(file) {
  const text = readFileSync(file, 'utf8')
  for (const m of text.matchAll(/-\[(?:#|rgb|\d+px)[^\]]*\]|style=\{\{/g)) report(file, text, m.index, `${m[0]} (use a token or a class in style.css)`)
}

checkCss(join(UI, 'style.css'))
checkVariables(join(UI, 'style.css'))
for (const name of readdirSync(UI).filter((f) => f.endsWith('.tsx'))) checkTsx(join(UI, name))

if (errors.length) {
  console.error(`${errors.join('\n')}\n\nRules: docs/design-system.md`)
  process.exit(1)
}
console.log('Design tokens: ok')
