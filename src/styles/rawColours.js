import * as espree from 'espree'

// Detects raw colours so the Vellum tokens stay the single source of colour.
// All 148 CSS named-colour keywords (transparent and currentColor are deliberately absent).
const NAMED = [
  'aliceblue', 'antiquewhite', 'aqua', 'aquamarine', 'azure', 'beige', 'bisque', 'black',
  'blanchedalmond', 'blue', 'blueviolet', 'brown', 'burlywood', 'cadetblue', 'chartreuse', 'chocolate',
  'coral', 'cornflowerblue', 'cornsilk', 'crimson', 'cyan', 'darkblue', 'darkcyan', 'darkgoldenrod',
  'darkgray', 'darkgreen', 'darkgrey', 'darkkhaki', 'darkmagenta', 'darkolivegreen', 'darkorange', 'darkorchid',
  'darkred', 'darksalmon', 'darkseagreen', 'darkslateblue', 'darkslategray', 'darkslategrey', 'darkturquoise', 'darkviolet',
  'deeppink', 'deepskyblue', 'dimgray', 'dimgrey', 'dodgerblue', 'firebrick', 'floralwhite', 'forestgreen',
  'fuchsia', 'gainsboro', 'ghostwhite', 'gold', 'goldenrod', 'gray', 'green', 'greenyellow',
  'grey', 'honeydew', 'hotpink', 'indianred', 'indigo', 'ivory', 'khaki', 'lavender',
  'lavenderblush', 'lawngreen', 'lemonchiffon', 'lightblue', 'lightcoral', 'lightcyan', 'lightgoldenrodyellow', 'lightgray',
  'lightgreen', 'lightgrey', 'lightpink', 'lightsalmon', 'lightseagreen', 'lightskyblue', 'lightslategray', 'lightslategrey',
  'lightsteelblue', 'lightyellow', 'lime', 'limegreen', 'linen', 'magenta', 'maroon', 'mediumaquamarine',
  'mediumblue', 'mediumorchid', 'mediumpurple', 'mediumseagreen', 'mediumslateblue', 'mediumspringgreen', 'mediumturquoise', 'mediumvioletred',
  'midnightblue', 'mintcream', 'mistyrose', 'moccasin', 'navajowhite', 'navy', 'oldlace', 'olive',
  'olivedrab', 'orange', 'orangered', 'orchid', 'palegoldenrod', 'palegreen', 'paleturquoise', 'palevioletred',
  'papayawhip', 'peachpuff', 'peru', 'pink', 'plum', 'powderblue', 'purple', 'rebeccapurple',
  'red', 'rosybrown', 'royalblue', 'saddlebrown', 'salmon', 'sandybrown', 'seagreen', 'seashell',
  'sienna', 'silver', 'skyblue', 'slateblue', 'slategray', 'slategrey', 'snow', 'springgreen',
  'steelblue', 'tan', 'teal', 'thistle', 'tomato', 'turquoise', 'violet', 'wheat',
  'white', 'whitesmoke', 'yellow', 'yellowgreen',
]
const FUNCTIONS = 'rgba?|hsla?|hwb|lab|lch|oklab|oklch|color'
const HEX = /(?:#|%23)(?:[0-9a-f]{8}|[0-9a-f]{6}|[0-9a-f]{3,4})(?![\w-])/gi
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
    const raw = decl.slice(i + 1)
    const hits = []
    // url() bodies can hold colours (SVG data URIs); a bare #id fragment is not one.
    for (const m of raw.matchAll(/url\(\s*(["']?)([^)]*?)\1\s*\)/gi)) {
      if (!m[2].startsWith('#')) hits.push(...(m[2].match(HEX) || []))
    }
    const value = raw.replace(/url\([^)]*\)/gi, '').replace(/"[^"]*"|'[^']*'/g, '')
    hits.push(...hexAndFunctions(value))
    if (!NAME_FREE.test(prop)) hits.push(...(value.match(NAME) || []))
    found.push(...hits)
  }
  return found
}

// Strings, template pieces and JSX attribute values, from a real tokenizer so JSX text
// and regex literals cannot desync the scan.
// Known limits: named colours in JS strings are not flagged, and an anchor such as
// href="#bad" can false-positive as hex (handle that with ALLOW and a reason).
function stringLiterals(source) {
  const tokens = espree.tokenize(source, {
    ecmaVersion: 'latest',
    sourceType: 'module',
    ecmaFeatures: { jsx: true },
  })
  const out = []
  tokens.forEach((t, i) => {
    if (t.type === 'String' || t.type === 'Template') out.push(t.value)
    else if (t.type === 'JSXText') {
      const prev = tokens[i - 1]
      if (prev && prev.type === 'Punctuator' && prev.value === '=' && /^["']/.test(t.value)) out.push(t.value)
    }
  })
  return out
}

export function rawColoursInJs(source) {
  return stringLiterals(source).flatMap(hexAndFunctions)
}
