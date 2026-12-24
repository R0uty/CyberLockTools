import { JSON_SCHEMA, dump } from 'js-yaml'
import { Marked } from 'marked'
import { fenceFor, parseBlockBody, parseInfo } from '../blocks/blockFormat.js'
import { titleForSlug } from '../blocks/toolSlugs.js'
import {
  SEVERITIES,
  SEVERITY_LABELS,
  STATUS_LABELS,
  engagementProblems,
  findingsFor,
  formatDate,
  localIsoDate,
  normalizeSeverity,
  normalizeStatus,
  parseCvss,
} from '../vault/engagement.js'
import { WIKILINK, resolveLink } from '../vault/links.js'
import { imageNameFromHref } from '../vault/images.js'
import { parseFrontmatter, sanitizeFileName, titleFromPath } from '../vault/note.js'

// Builds the client report for one engagement as one Markdown string. Only named
// sections go in; everything else is left out and named in a warning, so a
// tester's private notes never reach the client and nothing is dropped silently.

const FINDING_SECTIONS = [
  ['Description'],
  ['Impact'],
  ['Steps to reproduce', 'Reproduction', 'Steps'],
  ['Evidence'],
  ['Recommendation', 'Remediation', 'Recommendations'],
  ['References', 'Reference'],
]
const ENGAGEMENT_SECTIONS = [['Executive summary', 'Summary'], ['Scope and approach'], ['Out of scope']]

// Headings the builder writes itself; the report view marks them for print page breaks.
export const REPORT_HEADINGS = { summary: 'Executive summary', findings: 'Findings' }
export const FINDING_TITLE = /^(?:F-\d+) /

const DEFAULT_TITLE = 'Penetration test'
const UNRATED = 'Unrated'
const LOCAL_URL = /^\s*(data|blob):/i
// Elements whose content the preview sanitiser drops along with the tag.
const RAW_TEXT_OPEN = /^<(script|style|textarea|title|xmp|iframe|noembed|noframes|noscript|plaintext)\b/i
const WIKILINK_AT_START = new RegExp(`^(?:${WIKILINK.source})`)

// One lexer decides everything: sections, headings, code, links and HTML. Line
// regexes disagree with marked about fences in lists, HTML blocks and indented
// code, and every disagreement could leak a private section into the report.
// The extension makes `[[link]]` one token, as the preview does, so links are only
// found where marked reads text.
const lexer = new Marked({
  extensions: [
    {
      name: 'wikilink',
      level: 'inline',
      start: (src) => src.indexOf('[['),
      tokenizer(src) {
        const match = WIKILINK_AT_START.exec(src)
        // A backtick may open a code span that marked would pair with a later one.
        if (!match || match[0].includes('`') || !match[1].trim()) return undefined
        return { type: 'wikilink', raw: match[0], target: match[1], alias: match[3] ?? null }
      },
      renderer: () => '',
    },
  ],
})

const sectionNames = (defs) =>
  new Map(defs.flatMap((names) => names.map((name) => [name.toLowerCase(), names[0]])))
const FINDING_NAMES = sectionNames(FINDING_SECTIONS)
const ENGAGEMENT_NAMES = sectionNames(ENGAGEMENT_SECTIONS)

// Field values are text, never Markdown: one line, with every character that could
// start markup escaped.
const escapeText = (value) =>
  String(value)
    .replace(/\s*[\r\n]+\s*/g, ' ')
    .replace(/[\\`*_[\]<>#!|~&]/g, '\\$&')

const isBlank = (text) => !/\S/.test(text)

// Trims blank lines at both ends but keeps the first line's indentation.
const tidy = (text) => text.replace(/^(?:[ \t]*\n)+/, '').replace(/\s+$/, '')

const fenced = (text, info = '') => {
  const fence = fenceFor(text)
  return `${fence}${info}\n${text}\n${fence}`
}

// ---------- sections ----------

// Splits note content on its top-level headings of level 1 or 2, ATX or setext,
// exactly as marked reads them. A level-1 heading is a boundary too: a `# Notes`
// must not ride along inside the section above it.
function splitSections(content) {
  const lead = []
  const sections = []
  let current = lead
  for (const token of lexer.lexer(content)) {
    if (token.type === 'heading' && token.depth <= 2) {
      current = []
      sections.push({ name: token.text.replace(/\s+/g, ' ').trim(), raws: current })
    } else {
      current.push(token.raw)
    }
  }
  return { lead: lead.join(''), sections: sections.map((s) => ({ name: s.name, text: s.raws.join('') })) }
}

// Picks the named sections; returns them by canonical name plus the names left out.
function pickSections(sections, names) {
  const picked = new Map()
  const dropped = []
  for (const { name, text } of sections) {
    const canonical = names.get(name.toLowerCase())
    if (canonical) {
      picked.set(canonical, picked.has(canonical) ? `${picked.get(canonical)}\n\n${text}` : text)
    } else if (!isBlank(text) && !dropped.includes(name)) {
      dropped.push(name)
    }
  }
  return { picked, dropped }
}

// ---------- tool blocks ----------

function toolMarkdown(slug, body, onUnreadable) {
  const parts = [`**Tool: ${escapeText(titleForSlug(slug) ?? slug)}**`]
  const parsed = parseBlockBody(body)
  if (!parsed.ok) {
    onUnreadable()
    parts.push(fenced(body))
  } else {
    if (Object.keys(parsed.input).length > 0) {
      const yaml = dump(parsed.input, { schema: JSON_SCHEMA, lineWidth: -1, noRefs: true }).replace(/\n$/, '')
      parts.push(fenced(yaml, 'yaml'))
    }
    if (parsed.output !== '') parts.push(fenced(parsed.output.replace(/\n$/, '')))
  }
  return parts.join('\n\n')
}

// ---------- HTML and images ----------

const isUnsafe = (token) =>
  token.type === 'html' || (token.type === 'image' && !LOCAL_URL.test(token.href ?? '') && !imageNameFromHref(token.href))

function childrenOf(token) {
  if (token.type === 'table') {
    return [...token.header, ...token.rows.flat()].flatMap((cell) => cell.tokens ?? [])
  }
  if (token.type === 'list') return token.items
  return token.tokens ?? []
}

const isLeaf = (token) => token.type !== 'table' && token.type !== 'list' && !token.tokens

// Ranges of `src` (from the top-level token starting at `start`) that hold HTML or
// remote images. When a nested token cannot be placed in the source (blockquote
// markers are not in nested raws), the whole top-level token goes: removing too much
// is safe, leaving HTML in is not.
function unsafeRangesIn(top, src, start, forceWhole) {
  const end = start + top.raw.length
  const whole = [[start, end, top.raw.endsWith('\n') ? '\n' : '']]
  if (isUnsafe(top)) return whole
  const ranges = []
  let cursor = start
  let skip = null
  let failed = false

  const visit = (token) => {
    if (failed) return
    const at = token.raw ? src.indexOf(token.raw, cursor) : -1
    const found = at !== -1 && at + token.raw.length <= end
    if (skip) {
      // Inside <script> and friends: everything up to the closing tag goes.
      if (token.type === 'html' && new RegExp(`^</${skip.tag}\\s*>`, 'i').test(token.raw)) {
        if (!found) failed = true
        else {
          ranges.push([skip.from, at + token.raw.length, ''])
          cursor = at + token.raw.length
          skip = null
        }
      }
      return
    }
    if (isUnsafe(token)) {
      if (!found) {
        failed = true
        return
      }
      const open = token.type === 'html' && RAW_TEXT_OPEN.exec(token.raw)
      const closed = open && new RegExp(`</${open[1]}\\s*>`, 'i').test(token.raw)
      if (open && !closed) skip = { tag: open[1], from: at }
      else ranges.push([at, at + token.raw.length, ''])
      cursor = at + token.raw.length
      return // an image's alt text goes with it
    }
    if (found && isLeaf(token)) cursor = at + token.raw.length
    for (const child of childrenOf(token)) visit(child)
  }

  for (const child of childrenOf(top)) visit(child)
  if (skip) ranges.push([skip.from, end, ''])
  if (failed || (forceWhole && ranges.length > 0)) return whole
  return ranges
}

const MAX_PASSES = 8

// Removes what the preview sanitiser would drop: raw HTML (comments included) and
// images that are neither stored in the vault nor data: or blob:. Repeats until nothing is left, since a
// removal can join text into new HTML (`<<b>script>`).
function stripUnsafe(text) {
  let src = text
  let removed = false
  for (let pass = 0; ; pass++) {
    const tokens = lexer.lexer(src)
    src = tokens.map((t) => t.raw).join('')
    const ranges = []
    let offset = 0
    for (const top of tokens) {
      ranges.push(...unsafeRangesIn(top, src, offset, pass >= MAX_PASSES))
      offset += top.raw.length
    }
    if (ranges.length === 0) return { text: src, removed }
    removed = true
    for (const [from, to, insert] of ranges.sort((a, b) => b[0] - a[0])) {
      src = src.slice(0, from) + insert + src.slice(to)
    }
  }
}

// ---------- rendering a section ----------

const shiftDepth = (depth, level) => Math.min(6, Math.max(level + 1, depth + level - 2))

// Replaces `[[links]]` that marked reads as links inside one top-level token. Each
// link token is placed in the raw by searching forward from the last token placed,
// so link text in code spans or code blocks is never touched.
function rewriteLinks(token, linkText) {
  const raw = token.raw
  const edits = []
  let cursor = 0
  const visit = (t) => {
    const at = t.raw ? raw.indexOf(t.raw, cursor) : -1
    if (t.type === 'wikilink') {
      if (at === -1) return
      // `![[embed]]` is not a link in the vault; it stays as written.
      if (raw[at - 1] !== '!') edits.push([at, t.raw.length, escapeText(linkText(t.target, t.alias))])
      cursor = at + t.raw.length
      return
    }
    if (isLeaf(t)) {
      if (at !== -1) cursor = at + t.raw.length
      return
    }
    for (const child of childrenOf(t)) visit(child)
  }
  if (token.type !== 'code') visit(token)
  let out = raw
  for (const [at, length, text] of edits.reverse()) out = out.slice(0, at) + text + out.slice(at + length)
  return out
}

const trailingNewlines = (raw) => /\n*$/.exec(raw)[0]

function headingsIn(tokens) {
  const found = []
  lexer.walkTokens(tokens, (t) => {
    if (t.type === 'heading') found.push(t)
  })
  return found
}

// Where marked sees a tool fence inside a list or blockquote, its lines carry the
// container's prefix (indent, `> `, list marker). The nested raw has the prefix
// removed, so the fence is found line by line and replaced by the rendered tool
// block with the same prefix. A fence that cannot be placed loses its `tool:` info
// string instead, so its YAML shows as plain code.
const LINE_PREFIX = /^(?:[ \t]*>[ \t]?|[ \t]*(?:[-*+]|\d{1,9}[.)])(?=[ \t]|$)|[ \t]+)*/
const TOOL_FENCE_LINE = /^([ \t>*+\d.)-]*?)(`{3,}|~{3,})[ \t]*tool:[a-z0-9][a-z0-9-]*[ \t]*$/gm

function codeTokensIn(token) {
  const found = []
  const visit = (t) => {
    if (t.type === 'code') found.push(t)
    else for (const child of childrenOf(t)) visit(child)
  }
  for (const child of childrenOf(token)) visit(child)
  return found
}

function findLines(lines, wanted, from) {
  for (let start = from; start + wanted.length <= lines.length; start++) {
    const prefixes = []
    const fits = wanted.every((text, k) => {
      const line = lines[start + k]
      if (!line.endsWith(text)) return false
      const prefix = line.slice(0, line.length - text.length)
      if (LINE_PREFIX.exec(prefix)[0] !== prefix) return false
      prefixes.push(prefix)
      return true
    })
    if (fits) return { start, prefix: prefixes[0] }
  }
  return null
}

function renderNestedTools(raw, token, onUnreadable) {
  const tools = codeTokensIn(token).filter((t) => parseInfo(t.lang ?? ''))
  if (tools.length === 0) return raw
  const lines = raw.split('\n')
  let from = 0
  for (const code of tools) {
    const wanted = code.raw.replace(/\n+$/, '').split('\n')
    const at = findLines(lines, wanted, from)
    if (!at) continue
    const rest = at.prefix.replace(/[-*+]|\d{1,9}[.)]/g, (m) => ' '.repeat(m.length))
    const rendered = toolMarkdown(parseInfo(code.lang), code.text, onUnreadable)
      .split('\n')
      .map((line, k) => (k === 0 ? at.prefix : line === '' ? rest.trimEnd() : rest) + line)
    lines.splice(at.start, wanted.length, ...rendered)
    from = at.start + rendered.length
  }
  return lines.join('\n').replace(TOOL_FENCE_LINE, (m, prefix, fence) => {
    onUnreadable()
    return `${prefix}${fence}`
  })
}

// A fenced code token whose raw does not end with a closing fence ran to the end of
// its section; it is rewritten closed so it cannot swallow what follows it.
function isUnclosedFence(token) {
  if (token.codeBlockStyle === 'indented') return false
  const lines = token.raw.replace(/\n+$/, '').split('\n')
  const open = /^ {0,3}(`{3,}|~{3,})/.exec(lines[0])
  if (!open) return false
  const close = new RegExp(`^ {0,3}${open[1][0] === '`' ? '`' : '~'}{${open[1].length},}[ \\t]*$`)
  return lines.length < 2 || !close.test(lines.at(-1))
}

// `note` collects what the warnings need: unreadable tool blocks, unclosed fences
// and the headings left at their level inside lists and quotes.
function renderToken(token, level, linkText, note) {
  const onUnreadable = () => (note.unreadable = true)
  if (token.type === 'code') {
    if (token.codeBlockStyle === 'indented') return token.raw
    const slug = parseInfo(token.lang ?? '')
    if (slug) return `\n${toolMarkdown(slug, token.text, onUnreadable)}\n\n`
    if (isUnclosedFence(token)) {
      note.unclosed = true
      return `${fenced(token.text, token.lang ?? '')}\n\n`
    }
    return token.raw
  }
  const raw = rewriteLinks(token, linkText)
  if (token.type === 'heading') {
    const relexed = lexer.lexer(raw).find((t) => t.type === 'heading')
    const text = (relexed ?? token).text.replace(/\s*\n\s*/g, ' ')
    return `${'#'.repeat(shiftDepth(token.depth, level))} ${text}${trailingNewlines(raw) || '\n'}`
  }
  // Lists and quotes are kept as written: rewriting their lines can move code out of
  // them. A heading inside one keeps its level, and the warnings say so.
  // Level 3 is a finding title; in a finding, level 4 reads as one of its sections.
  for (const h of headingsIn(childrenOf(token))) {
    if (h.depth <= Math.max(3, level)) note.nestedHeadings.push(plainText(h.tokens).trim() || h.text.trim())
  }
  return renderNestedTools(raw, token, onUnreadable)
}

// HTML and remote images go first, then every top-level token is rendered: links,
// tool blocks, headings shifted so a note's `##` lands at `level`.
function renderSection(text, level, linkText, note) {
  const stripped = stripUnsafe(text)
  const out = lexer.lexer(stripped.text).map((token) => renderToken(token, level, linkText, note))
  return { text: tidy(out.join('')), removed: stripped.removed }
}

// ---------- anchors ----------

function plainText(tokens = []) {
  return tokens
    .map((t) => {
      if (t.type === 'html') return ''
      if (t.tokens) return plainText(t.tokens)
      return t.text ?? ''
    })
    .join('')
}

// github-slugger: lowercase, drop punctuation, spaces to hyphens, number repeats.
export function slugger() {
  const occurrences = new Map()
  return (text) => {
    const base = text
      .toLowerCase()
      .replace(/[^\p{L}\p{M}\p{N}\p{Pc}\- ]/gu, '')
      .replace(/ /g, '-')
    let slug = base
    while (occurrences.has(slug)) {
      occurrences.set(base, occurrences.get(base) + 1)
      slug = `${base}-${occurrences.get(base)}`
    }
    occurrences.set(slug, 0)
    return slug
  }
}

// GitHub-style anchors for `targets` (heading lines in `body`), counting every
// heading before them as GitHub does. Each target takes the first heading that
// matches it, so one target not found leaves the others alone.
function anchorsFor(leadHeadings, body, targets) {
  const slug = slugger()
  for (const text of leadHeadings) slug(text)
  const wanted = new Set(targets)
  const anchors = new Map()
  for (const token of headingsIn(lexer.lexer(body))) {
    const anchor = slug(plainText(token.tokens))
    const line = token.raw.trim()
    if (wanted.has(line) && !anchors.has(line)) anchors.set(line, anchor)
  }
  return anchors
}

// ---------- fields ----------

function fieldValue(value) {
  if (value === undefined || value === null) return ''
  if (value instanceof Date) return formatDate(value)
  if (Array.isArray(value)) return value.map(fieldValue).filter((v) => v !== '').join(', ')
  if (typeof value === 'object') return JSON.stringify(value)
  return String(value).trim()
}

const listOf = (value) =>
  (Array.isArray(value) ? value : [value]).map(fieldValue).filter((v) => v !== '')

// A `YYYY-MM-DD` string that names no real day. Frontmatter keeps such a date as
// written, since YAML would roll `2026-02-31` over to March.
const isImpossibleDay = (value) =>
  typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value.trim()) && formatDate(value) === value

const quoteList = (items) => items.map((t) => `"${t}"`).join(', ')
const nestedHeadingWarning = (title, headings) =>
  headings.length === 1
    ? `"${title}": heading ${quoteList(headings)} in a list or quote keeps its level`
    : `"${title}": headings ${quoteList(headings)} in a list or quote keep their level`

// ---------- report ----------

export function buildReport({ engagement, notes, today = new Date() }) {
  const warnings = []
  const warn = (noteId, text) => warnings.push({ noteId, text })

  const engagementNote = engagement.note
  const engagementName = titleFromPath(engagementNote.path)
  const front = parseFrontmatter(String(engagementNote.body ?? '').replace(/\r\n?/g, '\n'))
  const data = front.data
  if (front.error) warn(engagementNote.id, 'Engagement: frontmatter could not be read')

  // Findings: sort and number before rendering, so links can name them.
  let falsePositives = 0
  const included = []
  for (const { note, data: fdata, error } of findingsFor(engagement, notes)) {
    const status = normalizeStatus(fdata.status)
    if (status === 'false-positive') {
      falsePositives++
      continue
    }
    const title = titleFromPath(note.path)
    const severity = normalizeSeverity(fdata.severity)
    const cvss = parseCvss(fdata.cvss)
    if (error) warn(note.id, `"${title}": frontmatter could not be read`)
    else if (!severity) warn(note.id, `"${title}": no valid severity`)
    included.push({ note, data: fdata, title, severity, status, cvss })
  }
  const rank = (f) => (f.severity ? SEVERITIES.indexOf(f.severity) : SEVERITIES.length)
  included.sort(
    (a, b) =>
      rank(a) - rank(b) ||
      (b.cvss.score ?? -1) - (a.cvss.score ?? -1) ||
      a.title.localeCompare(b.title) ||
      (a.note.path < b.note.path ? -1 : a.note.path > b.note.path ? 1 : 0),
  )
  included.forEach((f, i) => {
    f.id = `F-${String(i + 1).padStart(2, '0')}`
  })
  const byNoteId = new Map(included.map((f) => [f.note.id, f]))

  const linkText = (target, alias) => {
    const finding = byNoteId.get(resolveLink(target, notes)?.id)
    if (finding) return `${finding.id} ${finding.title}`
    return alias && !isBlank(alias) ? alias : target.trim()
  }
  // Links in field values become their text too.
  const fieldText = (value) =>
    escapeText(fieldValue(value).replace(new RegExp(WIKILINK.source, 'g'), (m, t, h, a) => (t.trim() ? linkText(t, a) : m)))

  // Turns one note into its sections, with links, tool blocks and HTML handled.
  const readNote = (note, title) => {
    const body = String(note.body ?? '').replace(/\r\n?/g, '\n')
    const seen = { unreadable: false, unclosed: false, nestedHeadings: [], removed: false }
    const render = (text, level) => {
      const out = renderSection(text, level, linkText, seen)
      seen.removed ||= out.removed
      return out.text
    }
    const done = () => {
      if (seen.unreadable) warn(note.id, `"${title}": a tool block could not be read`)
      if (seen.removed) warn(note.id, `"${title}": some HTML or images were removed`)
      if (seen.unclosed) warn(note.id, `"${title}": a code block is not closed`)
      const nested = [...new Set(seen.nestedHeadings)]
      if (nested.length) warn(note.id, nestedHeadingWarning(title, nested))
    }
    return { ...splitSections(parseFrontmatter(body).content), render, done }
  }

  const dropWarnings = (noteId, title, lead, dropped) => {
    if (lead) warn(noteId, `"${title}": text before the first section is not included in the report`)
    for (const name of dropped) warn(noteId, `"${title}": section "${name}" is not included in the report`)
  }

  // Engagement sections.
  const eng = readNote(engagementNote, engagementName)
  const engSections = pickSections(eng.sections, ENGAGEMENT_NAMES)
  dropWarnings(engagementNote.id, engagementName, !isBlank(eng.lead), engSections.dropped)
  const engText = (name, level) =>
    engSections.picked.has(name) ? eng.render(engSections.picked.get(name), level) : ''
  const summaryText = engText('Executive summary', 2)
  const approachText = engText('Scope and approach', 2)
  const outOfScopeText = engText('Out of scope', 3)
  eng.done()

  // Finding sections.
  for (const f of included) {
    const read = readNote(f.note, f.title)
    const { picked, dropped } = pickSections(read.sections, FINDING_NAMES)
    // The template leaves `## Description` empty, so text written above it still counts.
    const leadIsDescription = isBlank(picked.get('Description') ?? '')
    if (leadIsDescription && !isBlank(read.lead)) picked.set('Description', read.lead)
    dropWarnings(f.note.id, f.title, !leadIsDescription && !isBlank(read.lead), dropped)
    f.sections = []
    for (const [name] of FINDING_SECTIONS) {
      const text = picked.has(name) ? read.render(picked.get(name), 4) : ''
      if (!isBlank(text)) f.sections.push([name, text])
    }
    read.done()
    for (const name of ['Description', 'Recommendation']) {
      if (!f.sections.some(([n]) => n === name)) warn(f.note.id, `"${f.title}": no ${name}`)
    }
    if (!f.cvss.valid) warn(f.note.id, `"${f.title}": CVSS "${f.cvss.text}" is not a score or a vector`)
  }

  // Engagement fields.
  const client = fieldValue(data.client)
  const title = fieldValue(data.title) || DEFAULT_TITLE
  if (!client) warn(engagementNote.id, 'Engagement: client is missing')
  if (fieldValue(data.start) === '') warn(engagementNote.id, 'Engagement: dates are missing')
  for (const value of [data.start, data.end]) {
    if (isImpossibleDay(value)) warn(engagementNote.id, `Engagement: "${value.trim()}" is not a real date`)
  }
  if (included.length === 0) warn(null, 'No findings in this engagement')
  if (!summaryText) warn(engagementNote.id, 'Engagement: executive summary is missing')
  for (const problem of engagementProblems(notes)) {
    if (problem.folder !== engagement.folder) continue
    warn(null, `Engagement: more than one engagement note in "${problem.folder}"; the report uses "${engagementName}"`)
  }

  const reportDay = localIsoDate(today instanceof Date ? today : new Date(today))
  const dates = [data.start, data.end].map(fieldText).filter(Boolean).join(' – ')
  const cover = [
    client && `**Client:** ${fieldText(data.client)}`,
    fieldText(data.tester) && `**Prepared by:** ${fieldText(data.tester)}`,
    dates && `**Dates:** ${dates}`,
    fieldText(data.version) && `**Version:** ${fieldText(data.version)}`,
    `**Report date:** ${formatDate(reportDay)}`,
  ].filter(Boolean)

  // Body, after the contents list.
  const body = []
  const top = [] // [label, heading line]
  const section = (label, text) => {
    const line = `## ${label}`
    top.push([label, line])
    body.push(`${line}\n\n${text}`)
  }
  if (summaryText) section(REPORT_HEADINGS.summary, summaryText)

  const scope = listOf(data.scope).map((item) => `- ${fieldText(item)}`)
  const approach = [
    scope.join('\n'),
    approachText,
    outOfScopeText && `### Out of scope\n\n${outOfScopeText}`,
  ].filter(Boolean)
  if (approach.length > 0) section('Scope and approach', approach.join('\n\n'))

  const severityLabel = (f) => SEVERITY_LABELS[f.severity] ?? UNRATED
  const affected = (f) => fieldText(f.data.affected)
  const counts = [...SEVERITIES.map((s) => SEVERITY_LABELS[s]), UNRATED].map((label) => [
    label,
    included.filter((f) => severityLabel(f) === label).length,
  ])
  const summary = [
    [
      '| Severity | Count |',
      '| --- | --- |',
      ...counts.filter(([label, n]) => label !== UNRATED || n > 0).map(([label, n]) => `| ${label} | ${n} |`),
    ].join('\n'),
  ]
  if (included.length > 0) {
    summary.push(
      [
        '| ID | Title | Severity | Status | Affected |',
        '| --- | --- | --- | --- | --- |',
        ...included.map(
          (f) => `| ${f.id} | ${escapeText(f.title)} | ${severityLabel(f)} | ${STATUS_LABELS[f.status]} | ${affected(f)} |`,
        ),
      ].join('\n'),
    )
  }
  if (falsePositives > 0) {
    summary.push(
      falsePositives === 1
        ? '1 finding marked false positive is not included'
        : `${falsePositives} findings marked false positive are not included`,
    )
  }
  section('Findings summary', summary.join('\n\n'))

  const findingHeadings = []
  if (included.length > 0) {
    const blocks = included.map((f) => {
      const heading = `### ${f.id} ${escapeText(f.title)}`
      findingHeadings.push([`${f.id} ${escapeText(f.title)}`, heading])
      const rows = [
        ['Severity', severityLabel(f)],
        ['Status', STATUS_LABELS[f.status]],
        ['Affected', affected(f)],
        ['CVSS', f.cvss.text ? escapeText(f.cvss.text) : ''],
      ].filter(([, value]) => value)
      const table = ['|  |  |', '| --- | --- |', ...rows.map(([k, v]) => `| ${k} | ${v} |`)].join('\n')
      const sections = f.sections.map(([name, text]) => `#### ${name}\n\n${text}`)
      return [heading, table, ...sections].join('\n\n')
    })
    section(REPORT_HEADINGS.findings, blocks.join('\n\n'))
  }

  // A link definition in one note could turn text in another into a remote image
  // once the notes are joined, so the joined body is checked once more.
  const joined = stripUnsafe(body.join('\n\n'))
  if (joined.removed) warn(null, 'Some HTML or images were removed')

  const reportHeading = client ? `${title} — ${client}` : title
  const headingLines = top.map(([, line]) => line)
  const findingsAt = headingLines.indexOf('## Findings')
  if (findingsAt !== -1) headingLines.splice(findingsAt + 1, 0, ...findingHeadings.map(([, line]) => line))
  const anchors = anchorsFor([reportHeading, 'Contents'], joined.text, headingLines)
  const entry = (label, line, indent = '') => `${indent}- [${label}](#${anchors.get(line) ?? ''})`
  const contents = top.flatMap(([label, line]) => [
    entry(escapeText(label), line),
    ...(line === '## Findings' ? findingHeadings.map(([label2, line2]) => entry(label2, line2, '  ')) : []),
  ])

  const markdown = [
    `# ${fieldText(title)}${client ? ` — ${fieldText(data.client)}` : ''}`,
    cover.join('\\\n'),
    '**Confidential**',
    `## Contents\n\n${contents.join('\n')}`,
    joined.text.replace(/\s+$/, ''),
  ].join('\n\n') + '\n'

  const findings = included.map((f) => ({
    id: f.id,
    noteId: f.note.id,
    title: f.title,
    severity: f.severity,
    status: f.status,
  }))
  const fileName = `${sanitizeFileName(`${client || 'Engagement'} - ${title} - ${reportDay}`)}.md`
  return { markdown, warnings, findings, fileName }
}
