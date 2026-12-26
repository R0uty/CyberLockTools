// Turns text from files Rootbook did not write into Markdown that shows it as it is: escaped
// text, inline code or a fence. Nothing here lets a value start markup, a link or a tool block.

// Control characters, direction overrides that disguise text, and the two marks used below.
const UNSAFE = /[\p{Cc}\u202a-\u202e\u2066-\u2069\ue000\ue001]/gu
const plain = (value) => String(value ?? '').replace(/\r\n?/g, '\n').replace(UNSAFE, (c) => (c === '\n' || c === '\t' ? c : ''))

const oneLine = (value) => plain(value).replace(/\s+/g, ' ').trim()
const escapeInline = (text) => text.replace(/[\\`*_[\]<>#!|~&]/g, '\\$&')
// The preview finds [[links]] in the finished page, where escapes are gone, so a gap goes in.
const splitLinks = (text) => text.replace(/\\\[(?=\\\[)/g, '\\[ ')
// What would start a list, a rule or a heading underline.
const escapeStart = (line) => line.replace(/^([-+=])/, '\\$1').replace(/^(\d+)([.)])(?=\s|$)/, '$1\\$2')

/** One line of ordinary text. */
export const escapeText = (value) => splitLinks(escapeStart(escapeInline(oneLine(value))))

const longestRun = (text) => Math.max(0, ...(text.match(/`+/g) ?? []).map((run) => run.length))

/** Inline code; safe in a table cell too. */
export function inlineCode(value) {
  const text = oneLine(value)
  if (!text) return ''
  const ticks = '`'.repeat(longestRun(text) + 1)
  const pad = /^`|`$/.test(text) ? ' ' : ''
  return `${ticks}${pad}${text.replace(/\|/g, '\\|')}${pad}${ticks}`
}

/** A code block whose fence is longer than any run of backticks in `value`. */
export function fence(value) {
  const text = plain(value).replace(/^\n+|\s+$/g, '')
  const ticks = '`'.repeat(Math.max(3, longestRun(text) + 1))
  return `${ticks}\n${text}\n${ticks}`
}

const BLOCKS = new Set(['P', 'DIV', 'H1', 'H2', 'H3', 'H4', 'H5', 'H6', 'UL', 'OL', 'TABLE', 'TR', 'BLOCKQUOTE'])
const DROPPED = new Set(['SCRIPT', 'STYLE', 'TEMPLATE', 'HEAD', 'NOSCRIPT', 'IFRAME', 'OBJECT'])
const BULLET = '\ue000'
const HELD = '\ue001'

/** The readable text of an HTML fragment, as Markdown paragraphs, lists and code. */
export function htmlToMarkdown(html) {
  // Parsed into a document of its own, where no script runs and nothing loads.
  const doc = new DOMParser().parseFromString(plain(html), 'text/html')
  const held = []
  const hold = (text) => `${HELD}${held.push(text) - 1}${HELD}`
  const render = (node) => {
    if (node.nodeType === 3) return escapeInline(node.data.replace(/\s+/g, ' '))
    if (node.nodeType !== 1 || DROPPED.has(node.tagName)) return ''
    if (node.tagName === 'BR') return '\n'
    if (node.tagName === 'PRE') return node.textContent.trim() ? `\n\n${hold(fence(node.textContent))}\n\n` : ''
    if (node.tagName === 'CODE') return node.textContent.trim() ? hold(inlineCode(node.textContent)) : ''
    const inner = [...node.childNodes].map(render).join('')
    if (node.tagName === 'LI') return `\n${BULLET}${inner.trim()}\n`
    if (node.tagName === 'A') {
      const href = node.getAttribute('href') ?? ''
      return /^https?:/i.test(href) && node.textContent.trim() !== href ? `${inner} (${escapeInline(oneLine(href))})` : inner
    }
    return BLOCKS.has(node.tagName) ? `\n\n${inner}\n\n` : inner
  }
  return splitLinks(render(doc.body))
    .split('\n')
    .map((line) => line.trim())
    .map((line) => (line.startsWith(BULLET) ? `- ${escapeStart(line.slice(1).trim())}` : escapeStart(line)))
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .replace(/(^- .*)\n\n(?=- )/gm, '$1\n')
    .trim()
    .replace(new RegExp(`${HELD}(\\d+)${HELD}`, 'g'), (_, i) => held[i])
}
