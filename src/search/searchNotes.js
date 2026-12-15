import { titleFromPath } from '../vault/note.js'
import { openFence, closesFence } from '../vault/links.js'
import { parseInfo, parseBlockBody } from '../blocks/blockFormat.js'
import { treeOrder } from '../shell/tree.js'

export const MAX_LINES = 200
export const MAX_PER_NOTE = 20
export const SNIPPET_RADIUS = 60

const NON_ASCII = /[^ -~\t\n\r]/
const lf = text => String(text ?? '').replace(/\r\n/g, '\n')

export function normalizeQuery(raw) {
  const cut = String(raw ?? '').trim().split(/[\r\n]/)[0]
  return cut.trim()
}

// Case-fold per code point so a fold that changes length (İ, ẞ) cannot shift offsets:
// `ostart[i]`/`oend[i]` give the original range of folded unit i.
function fold(text) {
  if (!NON_ASCII.test(text)) return { folded: text.toLowerCase(), ostart: null, oend: null }
  let folded = ''
  const ostart = []
  const oend = []
  let i = 0
  for (const ch of text) {
    const lower = ch === 'ς' ? 'σ' : ch.toLowerCase()
    for (let k = 0; k < lower.length; k++) { ostart.push(i); oend.push(i + ch.length) }
    folded += lower
    i += ch.length
  }
  return { folded, ostart, oend }
}

// All non-overlapping matches of the (already folded, if needed) needle, as [from, to)
// ranges on the original line.
function findAll(line, needle, matchCase) {
  const out = []
  let hay = line
  let ostart = null
  let oend = null
  if (!matchCase) ({ folded: hay, ostart, oend } = fold(line))
  let pos = 0
  for (;;) {
    const at = hay.indexOf(needle, pos)
    if (at === -1) break
    const end = at + needle.length
    out.push(ostart ? [ostart[at], oend[end - 1]] : [at, end])
    pos = end
  }
  return out
}

function makeSnippet(line, ranges, prefix = '') {
  const [s, e] = ranges[0]
  let ws = Math.max(0, s - SNIPPET_RADIUS)
  let we = Math.min(line.length, e + SNIPPET_RADIUS)
  if (ws > 0 && isLow(line.charCodeAt(ws))) ws++
  if (we < line.length && isHigh(line.charCodeAt(we - 1))) we--
  const lead = (ws > 0 ? '…' : '')
  const shift = prefix.length + lead.length
  const snippet = prefix + lead + line.slice(ws, we) + (we < line.length ? '…' : '')
  const marks = ranges
    .filter(([a, b]) => a >= ws && b <= we)
    .map(([a, b]) => [a - ws + shift, b - ws + shift])
  return { snippet, marks }
}

const isLow = c => c >= 0xdc00 && c <= 0xdfff
const isHigh = c => c >= 0xd800 && c <= 0xdbff

// String leaves of an input value, with dotted key paths; numbers and booleans as text.
function leaves(key, value, out) {
  if (Array.isArray(value)) value.forEach((v, i) => leaves(`${key}.${i}`, v, out))
  else if (value && typeof value === 'object') {
    for (const [k, v] of Object.entries(value)) leaves(`${key}.${k}`, v, out)
  } else if (value !== null && value !== undefined) out.push([key, String(value)])
}

// [prefix, text] pairs for a readable tool block: input values, then output lines.
function decodedLines(parsed) {
  const lines = []
  const found = []
  for (const [key, value] of Object.entries(parsed.input)) leaves(key, value, found)
  for (const [key, text] of found) {
    const parts = text.split('\n')
    lines.push([`${key}: `, parts[0]], ...parts.slice(1).map(p => ['', p]))
  }
  if (parsed.output) lines.push(...parsed.output.split('\n').map(p => ['', p]))
  return lines
}

// Visits every searchable line of a note body: `visit(text, line, from, to, block, prefix)`.
function eachLine(body, visit) {
  const lines = body.split('\n')
  const starts = []
  let off = 0
  for (const l of lines) { starts.push(off); off += l.length + 1 }
  const raw = i => visit(lines[i], i + 1, starts[i], starts[i] + lines[i].length, null, '')
  let i = 0
  while (i < lines.length) {
    const fence = openFence(lines[i])
    if (!fence) { raw(i); i++; continue }
    let close = lines.length
    for (let j = i + 1; j < lines.length; j++) {
      if (closesFence(lines[j], fence)) { close = j; break }
    }
    const last = Math.min(close, lines.length - 1)
    const info = lines[i].replace(/^\s*(`{3,}|~{3,})/, '')
    const parsed = close < lines.length && parseInfo(info)
      ? parseBlockBody(lines.slice(i + 1, close).join('\n'))
      : null
    if (parsed?.ok) {
      const from = starts[i]
      const to = from + lines[i].length
      for (const [prefix, text] of decodedLines(parsed)) visit(text, i + 1, from, to, { from }, prefix)
    } else {
      for (let k = i; k <= last; k++) raw(k)
    }
    i = last + 1
  }
}

export function searchNotes(notes, query, { matchCase = false } = {}) {
  const q = normalizeQuery(query)
  const result = { totalMatches: 0, totalNotes: 0, shownLines: 0, truncated: false, groups: [] }
  if (!q) return result
  const needle = matchCase ? q : fold(q).folded
  const byId = new Map(notes.map(n => [n.id, n]))
  for (const id of treeOrder(notes)) {
    const note = byId.get(id)
    const path = note.path
    const pathMatch = findAll(path, needle, matchCase).length > 0
    const group = {
      noteId: id, path, title: titleFromPath(path), folder: path.includes('/') ? path.slice(0, path.lastIndexOf('/')) : '',
      pathMatch, matchCount: 0, lineCount: 0, hiddenLines: 0, hits: [],
    }
    eachLine(lf(note.body), (text, line, from, to, block, prefix) => {
      const ranges = findAll(text, needle, matchCase)
      if (!ranges.length) return
      group.matchCount += ranges.length
      group.lineCount++
      if (group.hits.length >= MAX_PER_NOTE) return
      if (result.shownLines >= MAX_LINES) { result.truncated = true; return }
      const { snippet, marks } = makeSnippet(text, ranges, prefix)
      const [a, b] = ranges[0]
      group.hits.push({
        line, snippet, marks,
        from: block ? from : from + a, to: block ? to : from + b,
        text: block ? '' : text.slice(a, b), block,
      })
      result.shownLines++
    })
    group.hiddenLines = group.lineCount - group.hits.length
    if (!group.lineCount && !pathMatch) continue
    if (pathMatch) group.matchCount++
    result.totalMatches += group.matchCount
    result.totalNotes++
    result.groups.push(group)
  }
  return result
}

// Where a hit now lives in `body`: the same range if its text is still there, else the
// occurrence of the text nearest the old line, else the start of that line.
export function relocate(body, { from, to, text, line }) {
  const b = lf(body)
  if (text && b.slice(from, to) === text) return { from, to }
  if (text) {
    let best = null
    let ln = 1
    let scanned = 0
    let at = b.indexOf(text)
    while (at !== -1) {
      for (let k = b.indexOf('\n', scanned); k !== -1 && k < at; k = b.indexOf('\n', scanned)) { ln++; scanned = k + 1 }
      const dist = Math.abs(ln - line)
      if (!best || dist < best.dist) best = { from: at, dist }
      at = b.indexOf(text, at + 1)
    }
    if (best) return { from: best.from, to: best.from + text.length }
  }
  const lines = b.split('\n')
  const target = Math.min(Math.max(line, 1), lines.length)
  let start = 0
  for (let i = 0; i < target - 1; i++) start += lines[i].length + 1
  return { from: start, to: start }
}
