import { parseFrontmatter, titleFromPath } from './note.js'

export const WIKILINK = /(?<!!)\[\[([^[\]\n|#]+)(?:#([^[\]\n|]*))?(?:\|([^[\]\n]*))?\]\]/g

const FENCE = /^\s*(```|~~~)/
const MAX_LINE = 120

// Offset ranges [from, to) of the body that must not yield links.
function codeRanges(body, start) {
  const ranges = []
  if (start > 0) ranges.push([0, start])
  let fence = null
  let fenceFrom = 0
  let pos = start
  while (pos <= body.length) {
    const nl = body.indexOf('\n', pos)
    const end = nl === -1 ? body.length : nl
    const line = body.slice(pos, end)
    const m = FENCE.exec(line)
    if (m) {
      if (!fence) {
        fence = m[1]
        fenceFrom = pos
      } else if (fence === m[1]) {
        ranges.push([fenceFrom, end])
        fence = null
      }
    } else if (!fence) {
      inlineCode(line, pos, ranges)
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
  const start = text.length - parseFrontmatter(text).content.length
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

export function renameLinks(body, renamed, before, after) {
  const renamedAfter = after.find((note) => note.id === renamed.id)
  if (!renamedAfter) return body
  const name = linkNameFor(renamedAfter, after)
  let result = body
  const hits = parseLinks(body).filter((l) => resolveLink(l.target, before)?.id === renamed.id)
  for (const link of hits.reverse()) {
    const heading = link.heading === null ? '' : `#${link.heading}`
    const alias = link.alias === null ? '' : `|${link.alias}`
    result = `${result.slice(0, link.from)}[[${name}${heading}${alias}]]${result.slice(link.to)}`
  }
  return result
}
