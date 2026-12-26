import { frontmatterEnd, titleFromPath } from './note.js'

export const WIKILINK = /(?<!!)\[\[([^[\]\n|#]+)(?:#([^[\]\n|]*))?(?:\|([^[\]\n]*))?\]\]/g

const FENCE_OPEN = /^\s*(`{3,}|~{3,})(.*)$/
const FENCE_CLOSE = /^\s*(`{3,}|~{3,})\s*$/
const MAX_LINE = 120

// The fence a line opens, as `{ char, length }`, or null. A backtick fence's info
// string may not contain a backtick.
export function openFence(line) {
  const m = FENCE_OPEN.exec(line)
  if (!m) return null
  const char = m[1][0]
  if (char === '`' && m[2].includes('`')) return null
  return { char, length: m[1].length }
}

// Whether a line closes `fence`: a run of the same character, at least as long, with
// only whitespace after it.
export function closesFence(line, fence) {
  const m = FENCE_CLOSE.exec(line)
  return Boolean(m) && m[1][0] === fence.char && m[1].length >= fence.length
}

// Offset ranges [from, to) of the body that must not yield links.
export function codeRanges(body, start) {
  const ranges = []
  if (start > 0) ranges.push([0, start])
  let fence = null
  let fenceFrom = 0
  let pos = start
  while (pos <= body.length) {
    const nl = body.indexOf('\n', pos)
    const end = nl === -1 ? body.length : nl
    const line = body.slice(pos, end)
    if (fence) {
      if (closesFence(line, fence)) {
        ranges.push([fenceFrom, end])
        fence = null
      }
    } else {
      fence = openFence(line)
      if (fence) fenceFrom = pos
      else inlineCode(line, pos, ranges)
    }
    if (nl === -1) break
    pos = nl + 1
  }
  if (fence) ranges.push([fenceFrom, body.length])
  return ranges
}

function inlineCode(line, offset, ranges) {
  const runs = []
  const re = /`+/g
  let m
  while ((m = re.exec(line))) runs.push([m.index, m[0].length])
  for (let i = 0; i < runs.length; i++) {
    const [at, len] = runs[i]
    const j = runs.findIndex((r, k) => k > i && r[1] === len)
    if (j === -1) continue
    ranges.push([offset + at, offset + runs[j][0] + len])
    i = j
  }
}

function lineAt(body, from) {
  const startLine = body.lastIndexOf('\n', from - 1) + 1
  const nl = body.indexOf('\n', from)
  const text = body.slice(startLine, nl === -1 ? body.length : nl).trim()
  return text.length > MAX_LINE ? `${text.slice(0, MAX_LINE)}…` : text
}

export function parseLinks(body) {
  const text = String(body ?? '')
  const start = frontmatterEnd(text)
  const ranges = codeRanges(text, start)
  const links = []
  for (const m of text.matchAll(WIKILINK)) {
    const from = m.index
    const to = from + m[0].length
    if (!m[1].trim()) continue
    if (ranges.some(([a, b]) => from < b && to > a)) continue
    links.push({
      target: m[1],
      heading: m[2] ?? null,
      alias: m[3] ?? null,
      from,
      to,
      line: lineAt(text, from),
    })
  }
  return links
}

function normalizeTarget(target) {
  return String(target ?? '')
    .trim()
    .replace(/\\/g, '/')
    .replace(/^\/+/, '')
    .replace(/\.md$/i, '')
    .toLowerCase()
}

function better(a, b) {
  return a.path.length - b.path.length || a.path.localeCompare(b.path)
}

// One pass over the notes: lowercase path (no .md) -> note, and lowercase name -> notes
// sorted best-first (shortest path, then localeCompare).
function buildIndex(notes) {
  const byPath = new Map()
  const byName = new Map()
  for (const note of notes) {
    const path = note.path.replace(/\.md$/i, '').toLowerCase()
    if (!byPath.has(path) || better(note, byPath.get(path)) < 0) byPath.set(path, note)
    const name = titleFromPath(note.path).toLowerCase()
    if (!byName.has(name)) byName.set(name, [])
    byName.get(name).push(note)
  }
  for (const list of byName.values()) list.sort(better)
  return { byPath, byName }
}

function lookup(index, target) {
  const key = normalizeTarget(target)
  if (!key) return null
  return key.includes('/') ? (index.byPath.get(key) ?? null) : (index.byName.get(key)?.[0] ?? null)
}

// The index is cached per notes array (WeakMap), so repeated resolves against the same array
// are O(1) after the first. Callers must pass a new array when notes change (React state does).
const indexCache = new WeakMap()

export function resolveLink(target, notes) {
  let index = indexCache.get(notes)
  if (!index) {
    index = buildIndex(notes)
    indexCache.set(notes, index)
  }
  return lookup(index, target)
}

export function linkNamesFor(notes) {
  const { byName } = buildIndex(notes)
  const names = new Map()
  for (const note of notes) {
    const shared = byName.get(titleFromPath(note.path).toLowerCase()).length > 1
    names.set(note.id, shared ? note.path.replace(/\.md$/i, '') : titleFromPath(note.path))
  }
  return names
}

export function linkNameFor(note, notes) {
  const name = titleFromPath(note.path)
  const clash = notes.some(
    (other) => other.id !== note.id && titleFromPath(other.path).toLowerCase() === name.toLowerCase(),
  )
  return clash ? note.path.replace(/\.md$/i, '') : name
}

export function buildBacklinks(notes) {
  const map = new Map()
  const index = buildIndex(notes)
  for (const source of notes) {
    for (const link of parseLinks(source.body)) {
      const target = lookup(index, link.target)
      if (!target || target.id === source.id) continue
      if (!map.has(target.id)) map.set(target.id, [])
      map.get(target.id).push({ sourceId: source.id, line: link.line })
    }
  }
  return map
}

// Whether `[[name]]` parses back to one plain link that resolves to `note` in `notes`.
export function linkRoundTrips(name, note, notes) {
  const links = parseLinks(`[[${name}]]`)
  return (
    links.length === 1 &&
    links[0].target === name &&
    links[0].heading === null &&
    links[0].alias === null &&
    resolveLink(name, notes)?.id === note.id
  )
}

// Rewrites links in `body` after `renamed` moved (`before` -> `after` note lists): links
// to the renamed note get its new name, and links the renamed note would take over keep
// pointing at their old note through its folder form. Returns null when a new link text
// would not parse back to its note; the caller must then leave the body alone.
export function renameLinks(body, renamed, before, after) {
  const renamedAfter = after.find((note) => note.id === renamed.id)
  if (!renamedAfter) return body
  const edits = []
  for (const link of parseLinks(body)) {
    const was = resolveLink(link.target, before)
    if (!was) continue
    let target
    if (was.id === renamed.id) target = renamedAfter
    else if (was.id !== resolveLink(link.target, after)?.id) target = after.find((n) => n.id === was.id)
    if (!target) continue
    const name = linkNameFor(target, after)
    if (!linkRoundTrips(name, target, after)) return null
    edits.push({ link, name })
  }
  let result = body
  for (const { link, name } of edits.reverse()) {
    const heading = link.heading === null ? '' : `#${link.heading}`
    const alias = link.alias === null ? '' : `|${link.alias}`
    result = `${result.slice(0, link.from)}[[${name}${heading}${alias}]]${result.slice(link.to)}`
  }
  return result
}
