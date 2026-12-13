// Detects raw colours so the Vellum tokens stay the single source of colour.
const NAMED = [
  'white', 'black', 'gray', 'grey', 'silver', 'red', 'blue', 'green', 'yellow', 'orange',
  'purple', 'pink', 'brown', 'cyan', 'magenta', 'navy', 'teal', 'lime', 'maroon', 'olive',
  'aqua', 'fuchsia', 'gold',
]
const FUNCTIONS = 'rgba?|hsla?|hwb|lab|lch|oklab|oklch'
const HEX = /#(?:[0-9a-f]{8}|[0-9a-f]{6}|[0-9a-f]{3,4})(?![\w-])/gi
const FN = new RegExp(`(?<![\\w-])(?:${FUNCTIONS})\\(`, 'gi')
const NAME = new RegExp(`(?<![\\w-.#])(?:${NAMED.join('|')})(?![\\w-])`, 'gi')
// Properties whose values hold names, not colours.
const NAME_FREE = /^(?:font|font-family|animation|animation-name|transition|transition-property|counter-.*|grid-.*|content|will-change)$/i

function hexAndFunctions(text) {
  return [...(text.match(HEX) || []), ...(text.match(FN) || [])]
}

function declarations(css) {
  const out = []
  let acc = ''
  let depth = 0
  for (const ch of css) {
    if (ch === '(') depth++
    else if (ch === ')') depth = Math.max(0, depth - 1)
    if (depth === 0 && ch === '{') acc = ''
    else if (depth === 0 && (ch === ';' || ch === '}')) {
      if (acc.trim()) out.push(acc)
      acc = ''
    } else acc += ch
  }
  if (acc.trim()) out.push(acc)
  return out
}

export function rawColoursIn(css) {
  const clean = css.replace(/\/\*[\s\S]*?\*\//g, '')
  const found = []
  for (const decl of declarations(clean)) {
    const i = decl.indexOf(':')
    if (i < 0) continue
    const prop = decl.slice(0, i).trim()
    const value = decl
      .slice(i + 1)
      .replace(/url\([^)]*\)/gi, '')
      .replace(/"[^"]*"|'[^']*'/g, '')
    const hits = hexAndFunctions(value)
    if (!NAME_FREE.test(prop)) hits.push(...(value.match(NAME) || []))
    found.push(...hits)
  }
  return found
}

// Pulls the text of string and template literals out of JS/JSX, skipping comments.
function stringLiterals(source) {
  const out = []
  let i = 0
  while (i < source.length) {
    const ch = source[i]
    const next = source[i + 1]
    if (ch === '/' && next === '/') {
      while (i < source.length && source[i] !== '\n') i++
    } else if (ch === '/' && next === '*') {
      const end = source.indexOf('*/', i + 2)
      i = end < 0 ? source.length : end + 2
    } else if (ch === '"' || ch === "'" || ch === '`') {
      let j = i + 1
      let text = ''
      while (j < source.length && source[j] !== ch) {
        if (source[j] === '\\') { text += source[j + 1] ?? ''; j += 2 } else { text += source[j]; j++ }
      }
      out.push(text)
      i = j + 1
    } else i++
  }
  return out
}

export function rawColoursInJs(source) {
  return stringLiterals(source).flatMap(hexAndFunctions)
}
