import { describe, it, expect } from 'vitest'
import { readFileSync, readdirSync, existsSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { contrastRatio } from './contrast.js'
import { rawColoursIn, rawColoursInJs } from './rawColours.js'

const ROOT = join(import.meta.dirname, '..', '..')
const read = (p) => readFileSync(join(ROOT, p), 'utf8')

// Files that still hold raw colours or dark rules. Each task removes the files it moves.
export const PENDING = new Set([
  'src/styles/pages/CORSAnalyzer.css',
  'src/styles/pages/CSSBeautifier.css',
  'src/styles/pages/CSVFormatter.css',
  'src/styles/pages/ColorConverter.css',
  'src/styles/pages/CronParser.css',
  'src/styles/pages/DiffViewer.css',
  'src/styles/pages/HTMLEncoder.css',
  'src/styles/pages/HTTPHeadersParser.css',
  'src/styles/pages/JSONFormatter.css',
  'src/styles/pages/JWTDebugger.css',
  'src/styles/pages/JWTEncoder.css',
  'src/styles/pages/MarkdownPreview.css',
  'src/styles/pages/NumberBaseConverter.css',
  'src/styles/pages/PasswordGenerator.css',
  'src/styles/pages/QRCodeGenerator.css',
  'src/styles/pages/RegexTester.css',
  'src/styles/pages/SQLFormatter.css',
  'src/styles/pages/SubnetCalculator.css',
  'src/styles/pages/TimestampConverter.css',
  'src/styles/pages/UUIDGenerator.css',
  'src/styles/pages/XMLFormatter.css',
  'src/styles/pages/YAMLFormatter.css',
  'src/tools/CSSBeautifier.jsx',
  'src/tools/ColorConverter.jsx',
  'src/tools/MarkdownPreview.jsx',
  'src/tools/PasswordGenerator.jsx',
  'src/tools/QRCodeGenerator.jsx',
])

// Files that may keep raw colours for good: { 'repo/relative/path.jsx': 'reason' }.
export const ALLOW = {}

function walk(dir, keep) {
  const out = []
  for (const name of readdirSync(join(ROOT, dir))) {
    const rel = `${dir}/${name}`
    if (statSync(join(ROOT, rel)).isDirectory()) out.push(...walk(rel, keep))
    else if (keep(rel)) out.push(rel)
  }
  return out
}

const cssFiles = walk('src/styles', (p) => p.endsWith('.css'))
const jsFiles = [...walk('src/pages', isSource), ...walk('src/tools', isSource)]
function isSource(p) {
  return /\.jsx?$/.test(p) && !/\.test\.jsx?$/.test(p)
}

const TOKENS = 'src/styles/shell/tokens.css'
function parseTokens() {
  const css = read(TOKENS).replace(/\/\*[\s\S]*?\*\//g, '')
  const tokens = {}
  for (const m of css.matchAll(/(--[\w-]+)\s*:\s*([^;]+);/g)) tokens[m[1]] = m[2].trim()
  return tokens
}
const tokens = parseTokens()
function hex(name) {
  let v = tokens[name]
  const alias = /^var\((--[\w-]+)\)$/.exec(v ?? '')
  if (alias) v = tokens[alias[1]]
  return v
}

const VALUES = {
  '--binding': '#3b1d1a',
  '--binding-deep': '#24110f',
  '--leaf': '#ebe1ca',
  '--page': '#f3ead6',
  '--plate': '#f8f1e1',
  '--field': '#fffaf0',
  '--ink': '#2b2118',
  '--ink-soft': '#4a3b2b',
  '--ink-faint': '#6b5a45',
  '--rule': '#cdbf9f',
  '--rule-strong': '#b9a882',
  '--rule-control': '#857150',
  '--rubric': '#8e2219',
  '--lapis': '#2c4a8a',
  '--selected': '#dfd2b3',
  '--ochre': '#7d5a10',
  '--verdigris': '#2f6b5e',
  '--tab': '#c9b78f',
  '--flow-recon': '#2c4a8a',
  '--flow-enumeration': '#2f6b5e',
  '--flow-entry-point': '#5a3d7a',
  '--flow-testing': '#7d5a10',
  '--flow-vulnerability': '#a4481c',
  '--flow-exploitation': '#8e2219',
  '--flow-analysis': '#5c4a36',
  '--error': 'var(--rubric)',
  '--warning': 'var(--ochre)',
  '--success': 'var(--verdigris)',
  '--info': 'var(--lapis)',
  '--font-display': "'IM Fell English', 'EB Garamond', Georgia, serif",
  '--font-body': "'EB Garamond', Georgia, serif",
  '--font-mono': "'IBM Plex Mono', ui-monospace, monospace",
  '--text-base': '17px',
  '--text-small': '15px',
  '--text-mono': '14px',
  '--paper': 'var(--page)',
  '--grid': 'var(--leaf)',
  '--panel': 'var(--plate)',
  '--red': 'var(--rubric)',
  '--blue': 'var(--lapis)',
}

const SURFACES = ['--page', '--leaf', '--plate', '--field']
const FLOWS = Object.keys(VALUES).filter((n) => n.startsWith('--flow-'))
const STATUS = ['--error', '--warning', '--success', '--info']
const PAIRS = [
  ...['--ink', '--ink-soft', '--ink-faint', '--rubric', '--lapis'].flatMap((fg) =>
    SURFACES.map((bg) => [fg, bg, 4.5]),
  ),
  ['--ink', '--selected', 4.5],
  ['--ink-soft', '--selected', 4.5],
  ['--ink', '--tab', 4.5],
  ['--page', '--ink', 4.5],
  ['--page', '--rubric', 4.5],
  ...STATUS.flatMap((fg) => ['--page', '--leaf', '--plate'].map((bg) => [fg, bg, 4.5])),
  ...FLOWS.flatMap((fg) => ['--plate', '--page'].map((bg) => [fg, bg, 3])),
  ...['--page', '--leaf', '--plate', '--field', '--selected'].map((bg) => ['--rule-control', bg, 3]),
]

describe('Vellum design tokens', () => {
  it('defines every Vellum value', () => {
    const actual = Object.fromEntries(Object.keys(VALUES).map((k) => [k, tokens[k]]))
    expect(actual).toEqual(VALUES)
  })

  it('has no dark palette', () => {
    const dark = cssFiles.filter((p) => {
      if (PENDING.has(p)) return false
      const css = read(p)
      return /prefers-color-scheme\s*:\s*dark/i.test(css) || /data-theme\s*=\s*["']?dark/i.test(css)
    })
    expect(dark).toEqual([])
  })

  it.each(PAIRS)('%s on %s is at least %s:1', (fg, bg, floor) => {
    expect(contrastRatio(hex(fg), hex(bg))).toBeGreaterThanOrEqual(floor)
  })
})

describe('raw colours', () => {
  const scan = () => {
    const found = {}
    for (const p of cssFiles) {
      if (p === TOKENS) continue
      const hits = rawColoursIn(read(p))
      if (hits.length) found[p] = hits
    }
    for (const p of jsFiles) {
      const hits = rawColoursInJs(read(p))
      if (hits.length) found[p] = hits
    }
    return found
  }

  it('has no raw colours outside tokens.css', () => {
    const offenders = Object.entries(scan())
      .filter(([p]) => !PENDING.has(p) && !(p in ALLOW))
      .map(([p, hits]) => `${p}: ${[...new Set(hits)].join(' ')}`)
    expect(offenders).toEqual([])
  })

  it('PENDING holds only files that still need moving', () => {
    const found = scan()
    const stale = [...PENDING].filter((p) => !existsSync(join(ROOT, p)) || !found[p])
    expect(stale).toEqual([])
  })
})

describe('fonts', () => {
  it('loads the Vellum fonts', () => {
    const main = read('src/main.jsx')
    expect(main).toMatch(/@fontsource\/eb-garamond/)
    expect(main).toMatch(/@fontsource\/im-fell-english/)
  })
})

// The body of the first `@media <query>` block, braces balanced so nested rules are kept.
function mediaBlock(css, query) {
  const start = css.search(new RegExp(`@media\\s*\\(${query}\\)\\s*\\{`))
  if (start === -1) return ''
  const open = css.indexOf('{', start)
  let depth = 0
  for (let i = open; i < css.length; i++) {
    if (css[i] === '{') depth++
    else if (css[i] === '}' && --depth === 0) return css.slice(open + 1, i)
  }
  return ''
}

describe('shell', () => {
  const shell = read('src/styles/shell/shell.css').replace(/\/\*[\s\S]*?\*\//g, '')

  it('shell drops the binding on phones', () => {
    const phone = mediaBlock(shell, 'max-width:\\s*699px')
    expect(phone).toMatch(/\.rb-shell\s*(,[^{]*)?\{[^}]*padding:\s*0\s*;/)
    expect(phone).toMatch(/\.rb-shell::after\s*\{[^}]*display:\s*none/)
    expect(phone).toMatch(/\.rb-shell \.rb-main\s*\{[^}]*background-image:\s*none/)
  })

  it('shell loads App.css and tokens.css before any shell component and its shell.css', () => {
    const imports = read('src/shell/Shell.jsx').split('\n').filter((line) => /^import\b/.test(line))
    const app = imports.findIndex((line) => line.includes('styles/app/App.css'))
    const tokens = imports.findIndex((line) => line.includes('styles/shell/tokens.css'))
    const firstLocal = imports.findIndex((line) => /from '\.\.?\//.test(line) || /^import '\.\//.test(line))
    expect(app).toBeGreaterThan(-1)
    expect(tokens).toBeGreaterThan(app)
    expect(firstLocal).toBeGreaterThan(tokens)
  })

  it('shell keeps focus visible on dark controls', () => {
    expect(shell).toMatch(/\.rb-tabs__item\.is-active :is\(\.rb-tabs__tab, \.rb-tabs__close\):focus-visible[^{]*\{[^}]*outline-color:\s*var\(--page\)/)
    expect(shell).toMatch(/\.rb-note__modes button\[aria-pressed='true'\]:focus-visible\s*\{[^}]*outline-color:\s*var\(--page\)/)
  })

  it('shell keeps tabs and plates visible in forced colours', () => {
    const forced = mediaBlock(shell, 'forced-colors:\\s*active')
    expect(forced).toMatch(/\.rb-tabs__tab/)
    expect(forced).toMatch(/\.rb-block/)
    expect(forced).toMatch(/border:\s*1px solid CanvasText/)
    expect(forced).toMatch(/\.rb-tabs__tab\[aria-selected="true"\]\s*\{[^}]*outline:\s*2px solid Highlight/)
  })

  it('shell has a lapis focus ring', () => {
    expect(shell).toMatch(/:focus-visible\s*\{[^}]*var\(--lapis\)/)
  })

  it('preview drop cap only on a leading paragraph', () => {
    expect(shell).toContain('.rb-note__preview > p:first-child::first-letter')
  })
})

// Garamond floor: a font size under 15px is only for mono text. A rule passes when every
// selector in it also has `font-family: var(--font-mono)` (or a mono `font:`) somewhere in the
// same file, so media-query overrides of mono rules pass. Sizes in em or % are not checked.
const FLOOR_FILES = ['src/styles/app/App.css', 'src/styles/shell/shell.css']
// { 'file | selector': 'reason' } for small sizes that are deliberately not mono.
const FLOOR_ALLOW = {}
const SIZE_TOKENS = { '--text-mono': 14, '--text-small': 15, '--text-base': 17 }

function sizeInPx(value) {
  const token = /^var\((--[\w-]+)\)$/.exec(value.trim())
  if (token) return SIZE_TOKENS[token[1]] ?? null
  const m = /(?:^|\s)(\d*\.?\d+)(px|rem)\b/.exec(` ${value}`)
  if (!m) return null
  return m[2] === 'rem' ? parseFloat(m[1]) * 16 : parseFloat(m[1])
}

function smallNonMonoSizes(css) {
  const clean = css.replace(/\/\*[\s\S]*?\*\//g, '')
  const rules = [...clean.matchAll(/([^{}]+)\{([^{}]*)\}/g)].map((m) => ({
    selectors: m[1].replace(/^[\s\S]*@media[^{]*$/, '').split(',').map((s) => s.trim()).filter(Boolean),
    body: m[2],
  }))
  const isMono = (body) => /(?:^|;)\s*font(?:-family)?\s*:[^;]*var\(--font-mono\)/.test(body)
  const mono = new Set(rules.filter((r) => isMono(r.body)).flatMap((r) => r.selectors))
  const out = []
  for (const { selectors, body } of rules) {
    if (isMono(body) || selectors.every((s) => mono.has(s))) continue
    for (const d of body.matchAll(/(?:^|;)\s*(font-size|font)\s*:\s*([^;]+)/g)) {
      const value = d[1] === 'font' ? d[2].split('/')[0].trim().split(/\s+/).pop() : d[2]
      const size = sizeInPx(value)
      if (size !== null && size < 15) out.push(`${selectors.join(', ')}: ${d[2].trim()}`)
    }
  }
  return out
}

describe('type floor', () => {
  it.each(FLOOR_FILES)('%s sets no non-mono font size under 15px', (file) => {
    const offenders = smallNonMonoSizes(read(file)).filter((o) => !(`${file} | ${o.split(':')[0]}` in FLOOR_ALLOW))
    expect(offenders).toEqual([])
  })

  it('catches a small Garamond size and passes a mono one', () => {
    expect(smallNonMonoSizes('.a { font-size: 0.8rem; }')).toEqual(['.a: 0.8rem'])
    expect(smallNonMonoSizes('.a { font: italic 400 13px/1.3 var(--font-body); }')).toHaveLength(1)
    expect(smallNonMonoSizes('.a { font-family: var(--font-mono); font-size: var(--text-mono); }')).toEqual([])
    expect(smallNonMonoSizes('.a { font-family: var(--font-mono); } @media (x) { .a { font-size: 13px; } }')).toEqual([])
  })
})

// --ink-faint on --selected is 4.41:1, under the 4.5 floor and outside PAIRS.
describe('selected surfaces', () => {
  const files = cssFiles.filter((p) => !PENDING.has(p))
  const rules = (css) => [...css.replace(/\/\*[\s\S]*?\*\//g, '').matchAll(/([^{}]+)\{([^{}]*)\}/g)].map((m) => [m[1].trim(), m[2]])

  it('no rule sets --selected and --ink-faint together', () => {
    const bad = files.flatMap((p) =>
      rules(read(p))
        .filter(([, b]) => /background(?:-color)?:\s*var\(--selected\)/.test(b) && /(?:^|;|\s)color:\s*var\(--ink-faint\)/.test(b))
        .map(([s]) => `${p}: ${s}`),
    )
    expect(bad).toEqual([])
  })

  it('a --selected item re-colours its faint __desc', () => {
    const bad = files.flatMap((p) => {
      const rs = rules(read(p))
      return rs
        .filter(([s, b]) => /(--selected|--active)$/.test(s) && /background(?:-color)?:\s*var\(--selected\)/.test(b))
        .map(([s]) => s.replace(/^\./, ''))
        .filter((cls) => {
          const base = cls.replace(/--(selected|active)$/, '')
          const faintDesc = rs.some(([s, b]) => s === `.${base}__desc` && /color:\s*var\(--ink-faint\)/.test(b))
          const fixed = rs.some(([s, b]) => s === `.${cls} .${base}__desc` && /color:\s*var\(--ink-soft\)/.test(b))
          return faintDesc && !fixed
        })
        .map((c) => `${p}: ${c}`)
    })
    expect(bad).toEqual([])
  })
})
