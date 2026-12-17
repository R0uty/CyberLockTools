import { describe, it, expect } from 'vitest'
import { readFileSync, readdirSync, existsSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { contrastRatio } from './contrast.js'
import { rawColoursIn, rawColoursInJs } from './rawColours.js'

const ROOT = join(import.meta.dirname, '..', '..')
const read = (p) => readFileSync(join(ROOT, p), 'utf8')

// Files that still hold raw colours or dark rules. Each task removes the files it moves.
export const PENDING = new Set([])

// Files that may keep raw colours for good: { 'repo/relative/path.jsx': 'reason' }.
export const ALLOW = {
  'src/tools/ColorConverter.jsx': 'user-chosen and sample colours, and label text picked per user swatch, are data',
  'src/tools/CSSBeautifier.jsx': 'the example CSS it loads is sample input, not styling',
  'src/tools/QRCodeGenerator.jsx': 'QR codes must be true black on white to scan',
  'src/tools/MarkdownPreview.jsx': 'exported document stays neutral and works outside the app',
}

function walk(dir, keep) {
  const out = []
  for (const name of readdirSync(join(ROOT, dir))) {
    const rel = `${dir}/${name}`
    if (statSync(join(ROOT, rel)).isDirectory()) out.push(...walk(rel, keep))
    else if (keep(rel)) out.push(rel)
  }
  return out
}

// Files whose raw colours are allowed only inside their `@media print` block.
const PRINT_ONLY = {
  'src/styles/pages/Report.css': 'the printed report is plain #000 on #fff whatever the theme',
}
function withoutPrintBlock(css) {
  const start = css.search(/@media\s+print\s*\{/)
  if (start === -1) return css
  const open = css.indexOf('{', start)
  let depth = 0
  for (let i = open; i < css.length; i++) {
    if (css[i] === '{') depth++
    else if (css[i] === '}' && --depth === 0) return css.slice(0, start) + css.slice(i + 1)
  }
  return css
}

const cssFiles = walk('src/styles', (p) => p.endsWith('.css'))
const jsFiles = [...walk('src/pages', isSource), ...walk('src/tools', isSource)]
function isSource(p) {
  return /\.jsx?$/.test(p) && !/\.test\.jsx?$/.test(p)
}

const TOKENS = 'src/styles/shell/tokens.css'
const tokensCss = read(TOKENS).replace(/\/\*[\s\S]*?\*\//g, '')
// The body of the first top-level `{ ... }` block whose selector matches, braces balanced.
function blockBody(css, selector) {
  const start = css.indexOf(selector)
  if (start === -1) return ''
  const open = css.indexOf('{', start)
  let depth = 0
  for (let i = open; i < css.length; i++) {
    if (css[i] === '{') depth++
    else if (css[i] === '}' && --depth === 0) return css.slice(open + 1, i)
  }
  return ''
}
function parseDecls(body) {
  const out = {}
  for (const m of body.matchAll(/(--[\w-]+)\s*:\s*([^;]+);/g)) out[m[1]] = m[2].trim()
  return out
}
// Values come from the main `:root` block only; the @supports fallback is read separately.
const tokens = parseDecls(blockBody(tokensCss, ':root {'))
const fallback = parseDecls(blockBody(blockBody(tokensCss, '@supports not'), ':root'))

// Resolve a token to one hex for a mode, following var() aliases and light-dark(a, b).
function hexIn(name, mode) {
  let v = tokens[name]
  const alias = /^var\((--[\w-]+)\)$/.exec(v ?? '')
  if (alias) v = tokens[alias[1]]
  const ld = /^light-dark\(\s*([^,\s]+)\s*,\s*([^)\s]+)\s*\)$/.exec(v ?? '')
  if (ld) return mode === 'light' ? ld[1] : ld[2]
  return v
}

// [light, dark]; equal halves are written as one plain value.
const COLOURS = {
  '--binding': ['#3b1d1a', '#1a0f0c'],
  '--binding-deep': ['#24110f', '#0e0706'],
  '--leaf': ['#ebe1ca', '#211a14'],
  '--page': ['#f3ead6', '#1c1612'],
  '--plate': ['#f8f1e1', '#262019'],
  '--field': ['#fffaf0', '#14100c'],
  '--ink': ['#2b2118', '#ecdcb8'],
  '--ink-soft': ['#4a3b2b', '#cdb994'],
  '--ink-faint': ['#685742', '#ad9874'],
  '--rule': ['#cdbf9f', '#3e3226'],
  '--rule-strong': ['#b9a882', '#56462f'],
  // Spec says #8a7452, which is 2.91:1 on dark --selected (floor 3:1); nudged to #8d7755 (3.03:1).
  '--rule-control': ['#857150', '#8d7755'],
  '--rubric': ['#8e2219', '#e57a63'],
  '--lapis': ['#2c4a8a', '#93b2ec'],
  '--selected': ['#dfd2b3', '#3b2f22'],
  '--ochre': ['#7d5a10', '#d9a845'],
  '--verdigris': ['#2f6b5e', '#79c2a8'],
  '--tab': ['#c9b78f', '#4b3c2a'],
  '--flow-recon': ['#2c4a8a', '#93b2ec'],
  '--flow-enumeration': ['#2f6b5e', '#79c2a8'],
  '--flow-entry-point': ['#5a3d7a', '#bba0e2'],
  '--flow-testing': ['#7d5a10', '#d9a845'],
  '--flow-vulnerability': ['#a4481c', '#e9965f'],
  '--flow-exploitation': ['#8e2219', '#e57a63'],
  '--flow-analysis': ['#5c4a36', '#c6ad89'],
  '--output': ['#2b2118', '#100c09'],
  '--output-ink': ['#f3ead6', '#ecdcb8'],
  '--ribbon': ['#8e2219', '#8e2219'],
  '--ribbon-ink': ['#f3ead6', '#ecdcb8'],
  '--binding-ink': ['#f3ead6', '#ecdcb8'],
  '--output-edge': ['#2b2118', '#3e3226'],
  '--ribbon-mark': ['#8e2219', '#d9a845'],
  '--mark': ['#e8c25a', '#6b5218'],
  '--mark-ink': ['#2b2118', '#f6ebd0'],
}
const VALUES = {
  ...Object.fromEntries(
    Object.entries(COLOURS).map(([k, [l, d]]) => [k, l === d ? l : `light-dark(${l}, ${d})`]),
  ),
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
}

const SURFACES = ['--page', '--leaf', '--plate', '--field']
const FLOWS = Object.keys(VALUES).filter((n) => n.startsWith('--flow-'))
// Pairs that only make sense in lamplight: in light the mark is the ribbon colour itself.
const DARK_ONLY_PAIRS = [['--ribbon-mark', '--ribbon', 3]]
const STATUS = ['--error', '--warning', '--success', '--info']
const PAIRS = [
  ...['--ink', '--ink-soft', '--ink-faint', '--rubric', '--lapis'].flatMap((fg) =>
    SURFACES.map((bg) => [fg, bg, 4.5]),
  ),
  ['--ink', '--selected', 4.5],
  ['--ink-soft', '--selected', 4.5],
  ['--ink-faint', '--selected', 4.5],
  ['--page', '--success', 4.5],
  ['--ink', '--tab', 4.5],
  ['--page', '--ink', 4.5],
  ['--page', '--rubric', 4.5],
  ['--output-ink', '--output', 4.5],
  ['--ribbon-ink', '--ribbon', 4.5],
  ['--binding-ink', '--binding', 4.5],
  ['--ribbon-mark', '--tab', 3],
  ['--mark-ink', '--mark', 4.5],
  ...STATUS.flatMap((fg) => ['--page', '--leaf', '--plate'].map((bg) => [fg, bg, 4.5])),
  ...FLOWS.flatMap((fg) => ['--plate', '--page'].map((bg) => [fg, bg, 3])),
  ...['--page', '--leaf', '--plate', '--field', '--selected'].map((bg) => ['--rule-control', bg, 3]),
]

describe('Vellum design tokens', () => {
  it('defines every Vellum value in both palettes', () => {
    const actual = Object.fromEntries(Object.keys(VALUES).map((k) => [k, tokens[k]]))
    expect(actual).toEqual(VALUES)
  })

  it('keeps dark rules in tokens.css only', () => {
    const dark = cssFiles.filter((p) => {
      if (p === TOKENS || PENDING.has(p)) return false
      const css = read(p)
      return /prefers-color-scheme\s*:\s*dark/i.test(css) || /data-theme\s*=\s*["']?dark/i.test(css)
    })
    expect(dark).toEqual([])
  })

  it('sets color-scheme for system, light and dark', () => {
    expect(blockBody(tokensCss, ':root {')).toMatch(/color-scheme:\s*light dark;/)
    expect(blockBody(tokensCss, ':root[data-theme="light"]')).toMatch(/color-scheme:\s*light;/)
    expect(blockBody(tokensCss, ':root[data-theme="dark"]')).toMatch(/color-scheme:\s*dark;/)
  })

  it('falls back to light Vellum without light-dark()', () => {
    expect(tokensCss).toMatch(/@supports not \(color: light-dark\(#000, #fff\)\)/)
    expect(tokensCss.indexOf('@supports not')).toBeGreaterThan(tokensCss.indexOf(':root {'))
    const colourTokens = Object.entries(tokens)
      .filter(([, v]) => /^(#|light-dark\()/.test(v))
      .map(([k]) => k)
    expect(Object.keys(fallback).sort()).toEqual([...colourTokens].sort())
    expect([...colourTokens].sort()).toEqual(Object.keys(COLOURS).sort())
    for (const [name, [light]] of Object.entries(COLOURS)) expect(fallback[name]).toBe(light)
  })

  it('keeps native controls light when light-dark() is missing', () => {
    const block = blockBody(tokensCss, '@supports not')
    expect(block).toMatch(/:root,\s*:root\[data-theme\]\s*\{[^}]*color-scheme:\s*light;/)
  })

  it.each([
    ...PAIRS.flatMap((p) => ['light', 'dark'].map((mode) => [...p.slice(0, 2), mode, p[2]])),
    ...DARK_ONLY_PAIRS.map((p) => [...p.slice(0, 2), 'dark', p[2]]),
  ])(
    '%s on %s in %s is at least %s:1',
    (fg, bg, mode, floor) => {
      expect(contrastRatio(hexIn(fg, mode), hexIn(bg, mode))).toBeGreaterThanOrEqual(floor)
    },
  )
})

describe('raw colours', () => {
  const scan = () => {
    const found = {}
    for (const p of cssFiles) {
      if (p === TOKENS) continue
      const text = p in PRINT_ONLY ? withoutPrintBlock(read(p)) : read(p)
      const hits = rawColoursIn(text)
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

  it('graph note list keeps its content height when stacked', () => {
    const graph = read('src/styles/shell/graph.css').replace(/\/\*[\s\S]*?\*\//g, '')
    const narrow = mediaBlock(graph, 'max-width:\\s*700px')
    expect(narrow).toMatch(/\.rb-graph__list\s*\{[^}]*flex:\s*0 1 auto/)
  })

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
    expect(shell).toMatch(/\.rb-tabs__item\.is-active :is\(\.rb-tabs__tab, \.rb-tabs__close\):focus-visible[^{]*\{[^}]*outline-color:\s*var\(--ribbon-ink\)/)
    expect(shell).toMatch(/\.rb-note__modes button\[aria-pressed='true'\]:focus-visible\s*\{[^}]*outline-color:\s*var\(--page\)/)
  })

  it('focus rings on dark controls pass 3:1 in both palettes', () => {
    for (const mode of ['light', 'dark']) {
      expect(contrastRatio(hexIn('--page', mode), hexIn('--ink', mode))).toBeGreaterThanOrEqual(3)
      expect(contrastRatio(hexIn('--ribbon-ink', mode), hexIn('--ribbon', mode))).toBeGreaterThanOrEqual(3)
    }
  })

  it('the active tab is a ribbon', () => {
    const rule = /\.rb-shell \.rb-tabs__item\.is-active\s*\{([^}]*)\}/.exec(shell)
    expect(rule).not.toBeNull()
    expect(rule[1]).toMatch(/background:\s*var\(--ribbon\)/)
    expect(rule[1]).toMatch(/color:\s*var\(--ribbon-ink\)/)
    expect(rule[1]).toMatch(/box-shadow:\s*inset 0 3px 0 var\(--ribbon-mark\)/)
  })

  it('shell keeps tabs and plates visible in forced colours', () => {
    const forced = mediaBlock(shell, 'forced-colors:\\s*active')
    expect(forced).toMatch(/\.rb-tabs__tab/)
    expect(forced).toMatch(/\.rb-block/)
    expect(forced).toMatch(/border:\s*1px solid CanvasText/)
    expect(forced).toMatch(/\.rb-tabs__tab\[aria-selected="true"\]\s*\{[^}]*outline:\s*2px solid Highlight/)
    expect(forced).toMatch(/\.rb-theme-switch button\[aria-pressed='true'\],\s*\.rb-note__toolbar button\[aria-pressed='true'\]\s*\{[^}]*outline:\s*2px solid Highlight/)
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
const FLOOR_FILES = [
  'src/styles/app/App.css',
  'src/styles/shell/shell.css',
  'src/styles/shell/graph.css',
  'src/styles/shell/backup.css',
  'src/styles/shell/lock.css',
  ...walk('src/styles/pages', (p) => p.endsWith('.css')),
]
// { 'file | selector': 'reason' } for small sizes that are deliberately not mono.
const FM = 'src/styles/pages/FlowMap.css'
const FLOOR_ALLOW = {
  [`${FM} | .flow-map-flow-badge`]: 'glyph-only check mark in a 20px badge, no words',
  [`${FM} | .flow-map-details-summary::before`]: 'glyph-only disclosure arrow, no words',
  [`${FM} | .flow-map-node-check`]: 'SVG check glyph in viewBox units, scales with the graph',
  [`${FM} | .flow-map-node-label`]: 'SVG label in viewBox units, scales with the graph',
}
const GV = 'src/styles/shell/graph.css'
FLOOR_ALLOW[`${GV} | .rb-shell .rb-graph__label`] = 'SVG label in viewBox units, scales with the graph'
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
    const offenders = smallNonMonoSizes(read(file)).filter((o) => !(`${file} | ${o.slice(0, o.lastIndexOf(': '))}` in FLOOR_ALLOW))
    expect(offenders).toEqual([])
  })

  it('catches a small Garamond size and passes a mono one', () => {
    expect(smallNonMonoSizes('.a { font-size: 0.8rem; }')).toEqual(['.a: 0.8rem'])
    expect(smallNonMonoSizes('.a { font: italic 400 13px/1.3 var(--font-body); }')).toHaveLength(1)
    expect(smallNonMonoSizes('.a { font-family: var(--font-mono); font-size: var(--text-mono); }')).toEqual([])
    expect(smallNonMonoSizes('.a { font-family: var(--font-mono); } @media (x) { .a { font-size: 13px; } }')).toEqual([])
  })
})

// Light --ink-faint on --selected is 4.62:1. The rules below still keep faint text out of selected
// rows, so the faint __desc is re-coloured to --ink-soft.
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

describe('forced colours on tool pages', () => {
  it('App.css outlines selected and active controls', () => {
    const css = read('src/styles/app/App.css')
    const block = /@media\s*\(forced-colors:\s*active\)\s*\{[\s\S]*?outline:\s*2px solid Highlight/.exec(css)
    expect(block).not.toBeNull()
    expect(block[0]).toContain('[class*="--selected"]')
    expect(block[0]).toContain('[class*="--active"]')
  })
})

describe('old names are gone', () => {
  it('PENDING is empty', () => {
    expect([...PENDING]).toEqual([])
  })

  it('uses no retired variable names', () => {
    const files = walk('src', (p) => /\.(css|jsx?)$/.test(p) && p !== 'src/styles/vellum.test.js')
    const bad = files.filter((p) => /var\(--(paper|grid|panel|red|blue|color-[a-z-]+)[,)]/.test(read(p)))
    expect(bad).toEqual([])
  })

  it('no longer loads IBM Plex Sans', () => {
    expect(read('src/main.jsx')).not.toMatch(/@fontsource\/ibm-plex-sans/)
  })
})

// Every rule whose background is var(--ink) is sorted: a tool output strip moves to --output;
// a pressed/selected/active control, a primary or copy button, a badge or a toast stays an
// active fill (--ink with --page text, which is a cream fill with dark text in lamplight).
const OUTPUT_SELECTORS = [
  '.textarea.output',
  '.markdown-preview-box pre',
  '.rb-block__output',
]
const ACTIVE_FILL_SELECTORS = [
  '.app-feedback-toast',
  '.cta-button',
  '.toggle-btn.active',
  '.toggle-btn.active:hover',
  '.rb-shell .rb-graph__choice:has(input:checked)',
  '.copy-btn',
  '.encode-btn',
  '.btn-primary',
  '.match-number',
  '.cmdi-copy-btn',
  '.cmdi-quick-copy-btn',
  '.cron-button--primary',
  '.flow-map-button',
  '.graphql-accept-btn',
  '.graphql-category-btn--active',
  '.graphql-copy-btn',
  '.hpp-category-btn--active',
  '.ldap-copy-btn',
  '.ldap-quick-copy-btn',
  '.nosql-category-btn--active',
  '.pt-copy-btn',
  '.pt-quick-copy-btn',
  '.shell-copy-btn',
  '.shell-listener-copy-btn',
  '.sqli-accept-btn',
  '.sqli-category-btn--active',
  '.sqli-copy-btn',
  '.ssti-group-btn--active',
  '.skills-filter-pill.active, .skills-filter-pill.active:hover',
  '.subnet-calc-btn',
  '.tools-category-btn--active, .tools-category-btn--active:hover',
  '.xss-copy-btn',
  '.xss-quick-copy-btn',
  '.xxe-copy-btn',
  ".rb-note__toolbar button[aria-pressed='true']",
  ".rb-shell .rb-theme-switch button[aria-pressed='true']",
]

describe('output strips and active fills', () => {
  const rulesOf = (p) =>
    [...read(p).replace(/\/\*[\s\S]*?\*\//g, '').matchAll(/([^{}]+)\{([^{}]*)\}/g)].map((m) => ({
      selector: m[1].trim().replace(/\s+/g, ' '),
      body: m[2],
    }))
  const all = cssFiles.flatMap((p) => rulesOf(p).map((r) => ({ ...r, file: p })))
  const bg = (body) => /(?:^|;)\s*background(?:-color)?\s*:\s*([^;]+)/.exec(body)?.[1].trim()

  it('tool output strips use the output role', () => {
    expect(OUTPUT_SELECTORS.length).toBeGreaterThan(0)
    for (const sel of OUTPUT_SELECTORS) {
      const rule = all.find((r) => r.selector === sel && /var\(--output\)/.test(r.body))
      expect(rule, sel).toBeDefined()
      expect(bg(rule.body), sel).toBe('var(--output)')
      expect(rule.body, sel).toMatch(/(?:^|;)\s*color:\s*var\(--output-ink\)/)
      if (sel === '.textarea.output') {
        expect(rule.body, sel).toMatch(/border-color:\s*var\(--output-edge\)/)
        const holder = all.find((r) => r.selector === `${sel}::placeholder`)
        expect(holder?.body, sel).toMatch(/(?:^|;)\s*color:\s*var\(--output-ink\)/)
      } else {
        expect(rule.body, sel).toMatch(/box-shadow:\s*inset 0 0 0 1px var\(--output-edge\)/)
      }
    }
  })

  // Text in a light-surface colour needs a fill that is dark in both palettes (or flips with it).
  const FILLS = ['var(--ink)', 'var(--rubric)', 'var(--success)', 'var(--binding)']
  const LIGHT_TEXT = /(?:^|;)\s*color:\s*var\(--(?:page|leaf|plate|field)\)/
  const LIGHT_TEXT_ALLOW = {} // { 'file | selector': 'reason' }

  it('light-surface text always sits on a classified fill', () => {
    const bad = all
      .filter((r) => LIGHT_TEXT.test(r.body))
      .filter((r) => !FILLS.includes(bg(r.body)) && !(`${r.file} | ${r.selector}` in LIGHT_TEXT_ALLOW))
      .map((r) => `${r.file} | ${r.selector} | ${bg(r.body)}`)
    expect(bad).toEqual([])
  })

  it('the light-surface text guard flags text with no fill, as the boot text had', () => {
    expect(LIGHT_TEXT.test('margin: 0; color: var(--page);')).toBe(true)
    expect(FILLS.includes(bg('margin: 0; color: var(--page);'))).toBe(false)
  })

  it('every var(--ink) background is a classified active fill', () => {
    const ink = all.filter((r) => bg(r.body) === 'var(--ink)').map((r) => r.selector)
    expect(ink.filter((s) => !ACTIVE_FILL_SELECTORS.includes(s))).toEqual([])
    expect(ACTIVE_FILL_SELECTORS.filter((s) => !ink.includes(s))).toEqual([])
    expect(OUTPUT_SELECTORS.filter((s) => ink.includes(s))).toEqual([])
  })
})

describe('markdown preview code blocks', () => {
  const declsOf = (body) =>
    Object.fromEntries([...body.matchAll(/([\w-]+)\s*:\s*([^;]+);/g)].map((d) => [d[1], d[2].trim()]))
  // Flat rules (no nested at-rules) in load order; a later rule of equal specificity wins.
  function rulesFor(file, selector) {
    const css = read(file).replace(/\/\*[\s\S]*?\*\//g, '')
    const out = []
    for (const m of css.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
      if (m[1].split(',').some((s) => s.trim() === selector)) out.push(declsOf(m[2]))
    }
    return out
  }
  const effective = (selector) =>
    Object.assign(
      {},
      ...['src/styles/app/App.css', 'src/styles/pages/MarkdownPreview.css'].flatMap((f) =>
        rulesFor(f, selector),
      ),
    )

  it('the in-app preview pre is an output strip once both files load', () => {
    const pre = effective('.markdown-preview-box pre')
    expect(pre.background).toBe('var(--output)')
    expect(pre.color).toBe('var(--output-ink)')
    expect(pre.border ?? '').not.toMatch(/--rule|--page/)
    expect(pre['box-shadow']).toContain('var(--output-edge)')
  })

  it('code inside the preview pre takes the strip text colour on no fill of its own', () => {
    const code = effective('.markdown-preview-box pre code')
    expect(['inherit', 'var(--output-ink)']).toContain(code.color)
    expect(['none', 'transparent']).toContain(code.background)
    expect(code.border ?? '0').toMatch(/^(0|none)/)
  })
})

describe('report print stylesheet', () => {
  const strip = (text) => text.replace(/\/\*[\s\S]*?\*\//g, '')
  const css = strip(read('src/styles/pages/Report.css'))
  const start = css.search(/@media\s+print\s*\{/)
  const print = start === -1 ? '' : blockBody(css.slice(start), '@media')
  const shellCss = strip(read('src/styles/shell/shell.css'))
  const rulesOf = (text) =>
    [...text.matchAll(/([^{}]+)\{([^{}]*)\}/g)].map((m) => ({
      selectors: m[1].replace(/^[\s\S]*@media[^{]*$/, '').split(',').map((x) => x.trim()).filter(Boolean),
      decls: [...m[2].matchAll(/(?:^|;)\s*([\w-]+)\s*:\s*([^;]+)/g)].map((d) => ({ prop: d[1], important: /!important/.test(d[2]) })),
    }))
  // Rules whose last compound selector is the element `cls` itself (not a child element or pseudo-element).
  const targets = (rules, cls) =>
    rules.filter((r) => r.selectors.some((sel) => new RegExp(`\\.${cls}(?![\\w-])(?!.*\\.)(?!::)[^\\s>+~]*$`).test(sel)))
  const shellRules = rulesOf(shellCss)
  const printRules = rulesOf(print)
  const rule = (selector) => {
    const m = [...print.matchAll(/([^{}]+)\{([^{}]*)\}/g)].find((r) => r[1].split(',').map((x) => x.trim()).includes(selector))
    return m ? m[2] : ''
  }

  it('prints the report black on white in the light scheme', () => {
    const body = rule('.rb-report')
    expect(body).toMatch(/color-scheme:\s*light/)
    expect(body).toMatch(/(?:^|;|\s)color:\s*#000/)
    expect(body).toMatch(/background:\s*#fff/)
  })

  // Print rules must win over shell.css whatever the load order: every one is !important,
  // and shell.css sets none of these properties as !important.
  it.each([
    ['rb-left', ['display']],
    ['rb-tabs', ['display']],
    ['rb-main__bar', ['display']],
    ['rb-right', ['display']],
    ['rb-shell', ['display', 'height', 'overflow', 'padding', 'background-image']],
    ['rb-main', ['display', 'overflow', 'background-image', 'height']],
    ['rb-main__content', ['overflow', 'display', 'height']],
    ['rb-app', ['display', 'height']],
  ])('print beats shell.css on .%s %s', (cls, props) => {
    for (const prop of props) {
      const inShell = targets(shellRules, cls).flatMap((r) => r.decls).filter((d) => d.prop === prop)
      expect(inShell.some((d) => d.important), `${cls} ${prop} is !important in shell.css`).toBe(false)
      const inPrint = targets(printRules, cls).flatMap((r) => r.decls).filter((d) => d.prop === prop)
      expect(inPrint.length, `${cls} ${prop} set in print`).toBeGreaterThan(0)
      expect(inPrint.every((d) => d.important), `${cls} ${prop} print rule is !important`).toBe(true)
    }
  })

  it.each(['.rb-left', '.rb-tabs', '.rb-side', '.rb-right', '.rb-main__bar', '.rb-report__toolbar', '.rb-report__warnings', '.rb-shell::after'])(
    'hides %s when printing',
    (selector) => {
      expect(rule(selector)).toMatch(/display:\s*none\s*!important/)
    },
  )

  it('every print declaration is !important', () => {
    const plain = printRules.flatMap((r) => r.decls).filter((d) => !d.important).map((d) => d.prop)
    // Page breaks and the @page margin are not fought over by shell.css.
    expect(plain.filter((p) => !/^(break-|margin$)/.test(p))).toEqual([])
  })

  it('uses no tokens for colour in print', () => {
    const colourDecls = [...print.matchAll(/(?:^|;|\{)\s*((?:[\w-]*color[\w-]*)|background|border[\w-]*)\s*:\s*([^;}]+)/g)]
    expect(colourDecls.length).toBeGreaterThan(0)
    expect(colourDecls.filter((d) => /var\(--/.test(d[2])).map((d) => d[0])).toEqual([])
  })

  it('the guard sees a raw colour outside the print block of a print-only file', () => {
    const css = '.a { color: #fff; }\n@media print {\n  .b { color: #000; }\n}\n.c { color: red; }'
    expect(rawColoursIn(withoutPrintBlock(css))).toEqual(['#fff', 'red'])
  })

  it('the print rules target the report classes, not h3 or ids', () => {
    const sels = printRules.flatMap((r) => r.selectors)
    expect(sels).toContain('.rb-report .rb-report__break')
    expect(sels).toContain('.rb-report .rb-report__finding')
    const breaking = printRules.filter((r) => r.decls.some((d) => d.prop === 'break-before'))
    for (const sel of breaking.flatMap((r) => r.selectors)) {
      expect(sel).not.toMatch(/(^|[\s>+~])h[1-6]\b|#/)
    }
  })

  it('keeps raw colours inside the print block', () => {
    expect(rawColoursIn(css.replace(print, ''))).toEqual([])
    expect(new Set(rawColoursIn(print))).toEqual(new Set(['#000', '#fff']))
  })
})

describe('search panel layout', () => {
  const css = read('src/styles/shell/search.css')
  const rule = (selector) => {
    const m = new RegExp(`${selector.replace(/[.]/g, '\\.')}\\s*\\{([^}]*)\\}`).exec(css)
    return m ? parseDecls(m[1] + ';') : {}
  }
  const prop = (selector, name) => {
    const m = new RegExp(`${selector.replace(/[.]/g, '\\.')}\\s*\\{([^}]*)\\}`).exec(css)
    return new RegExp(`${name}\\s*:\\s*([^;]+);`).exec(m?.[1] ?? '')?.[1].trim()
  }
  it('grows into the free space with its results scrolling inside it', () => {
    expect(rule('.rb-shell .rb-search')).toBeDefined()
    expect(Number(prop('.rb-shell .rb-search', 'flex').split(/\s+/)[0])).toBeGreaterThanOrEqual(1)
    expect(prop('.rb-shell .rb-search', 'min-height')).toBe('0')
    expect(prop('.rb-shell .rb-search__results', 'overflow')).toMatch(/^(auto|scroll)$/)
    expect(prop('.rb-shell .rb-search__results', 'min-height')).toBe('0')
  })
})

describe('flow map vellum page', () => {
  const css = read('src/styles/pages/FlowMap.css').replace(/\/\*[\s\S]*?\*\//g, '')
  const rules = [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)].map((m) => ({
    selectors: m[1].replace(/^[\s\S]*@media[^{]*$/, '').split(',').map((s) => s.trim()).filter(Boolean),
    body: m[2],
  }))
  const bodiesOf = (sel) => rules.filter((r) => r.selectors.includes(sel)).map((r) => r.body).join(';')

  it('has no capitals, wide tracking, shadows or large radii', () => {
    expect(css).not.toMatch(/text-transform:\s*uppercase/)
    for (const m of css.matchAll(/letter-spacing:\s*([\d.]+)em/g)) expect(parseFloat(m[1])).toBeLessThanOrEqual(0.02)
    expect(css).not.toMatch(/box-shadow\s*:/)
    for (const m of css.matchAll(/border-radius:\s*([^;]+);/g)) {
      for (const v of m[1].trim().split(/\s+/)) expect(v === '0' || (/^[\d.]+px$/.test(v) && parseFloat(v) <= 2), m[0]).toBe(true)
    }
  })

  it.each(['.flow-map-selector-title', '.flow-map-group-label', '.flow-map-story h2'])(
    '%s is set in the display face',
    (sel) => {
      expect(bodiesOf(sel)).toMatch(/font(?:-family)?:[^;]*var\(--font-display\)/)
    },
  )

  it.each([
    '.flow-map-group-progress h2',
    '.flow-map-story-visual-kicker',
    '.flow-map-outcome-label',
    '.flow-map-evidence h4',
    '.flow-map-story-step',
  ])('%s is a red italic display label', (sel) => {
    const body = bodiesOf(sel)
    expect(body).toMatch(/font:\s*italic[^;]*var\(--font-display\)/)
    expect(body).toMatch(/color:\s*var\(--rubric\)/)
  })

  it('the ghost button is not the ink fill', () => {
    const body = bodiesOf('.flow-map-button--ghost')
    const bg = /(?:^|;)\s*background(?:-color)?\s*:\s*([^;]+)/.exec(body)?.[1].trim()
    const fg = /(?:^|;)\s*color\s*:\s*([^;]+)/.exec(body)?.[1].trim()
    expect(bg).toBeDefined()
    expect(bg).not.toBe('var(--ink)')
    expect(fg).not.toBe(bg)
  })
})
