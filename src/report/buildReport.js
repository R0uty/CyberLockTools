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
import { WIKILINK, closesFence, openFence, parseLinks, resolveLink } from '../vault/links.js'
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

const DEFAULT_TITLE = 'Penetration test'
const UNRATED = 'Unrated'
const LOCAL_URL = /^\s*(data|blob):/i
// Elements whose content the preview sanitiser drops along with the tag.
const RAW_TEXT_OPEN = /^<(script|style|textarea|title|xmp|iframe|noembed|noframes|noscript|plaintext)\b/i
const SECTION_HEADING = /^ {0,3}##(?=[ \t]|$)(.*)$/
const ATX_HEADING = /^ {0,3}(#{1,6})(?=[ \t]|$)(.*)$/

const lexer = new Marked()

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

// Splits note content on `## ` lines outside fenced code. Same-named sections are
// joined in order.
function splitSections(content) {
  const lead = []
  const sections = []
  let current = lead
  let fence = null
  for (const line of content.split('\n')) {
    if (fence) {
      if (closesFence(line, fence)) fence = null
    } else if ((fence = openFence(line))) {
      // inside code from here
    } else {
      const m = SECTION_HEADING.exec(line)
      if (m) {
        const name = m[1].replace(/(?:^|[ \t]+)#+[ \t]*$/, '').trim()
        current = []
        sections.push({ name, lines: current })
        continue
      }
    }
    current.push(line)
  }
  return { lead: lead.join('\n'), sections: sections.map((s) => ({ name: s.name, text: s.lines.join('\n') })) }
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

function toolBlock(slug, body, onUnreadable) {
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
  return `\n${parts.join('\n\n')}\n`
}

// Replaces `tool:<slug>` fences with a label and plain code blocks.
function renderToolBlocks(text, onUnreadable) {
  const lines = text.split('\n')
  const out = []
  let i = 0
  while (i < lines.length) {
    const fence = openFence(lines[i])
    if (!fence) {
      out.push(lines[i++])
      continue
    }
    let end = i + 1
    while (end < lines.length && !closesFence(lines[end], fence)) end++
    const slug = parseInfo(lines[i].trim().slice(fence.length))
    if (slug) out.push(toolBlock(slug, lines.slice(i + 1, end).join('\n'), onUnreadable))
    else out.push(...lines.slice(i, end + 1))
    i = end + 1
  }
  return out.join('\n')
}

// ---------- HTML and images ----------

const isUnsafe = (token) =>
  token.type === 'html' || (token.type === 'image' && !LOCAL_URL.test(token.href ?? ''))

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
// images whose URL is not data: or blob:. Repeats until nothing is left, since a
// removal can join text into new HTML (`<<b>script>`).
export function stripUnsafe(text) {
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

// ---------- headings ----------

// Rewrites setext headings (`Text` over `===` or `---`) as ATX headings of the same
// depth, so shiftHeadings can place them under the section like any other heading.
function setextToAtx(text) {
  const tokens = lexer.lexer(text)
  if (tokens.map((t) => t.raw).join('') !== text) return text
  return tokens
    .map((t) =>
      t.type === 'heading' && !/^ {0,3}#/.test(t.raw)
        ? `${'#'.repeat(t.depth)} ${t.text.replace(/\s*\n\s*/g, ' ')}${/\n*$/.exec(t.raw)[0]}`
        : t.raw,
    )
    .join('')
}

// Shifts ATX headings so a note's `##` lands at `level`; deeper headings follow one
// step per level, never above `level + 1` and never past 6. Closes a fence left
// open, so it cannot swallow the rest of the report.
function shiftHeadings(text, level) {
  const out = []
  let fence = null
  for (const line of text.split('\n')) {
    if (fence) {
      if (closesFence(line, fence)) fence = null
    } else if (!(fence = openFence(line))) {
      const m = ATX_HEADING.exec(line)
      if (m) {
        const depth = Math.min(6, Math.max(level + 1, m[1].length + level - 2))
        out.push(`${'#'.repeat(depth)}${m[2]}`)
        continue
      }
    }
    out.push(line)
  }
  if (fence) {
    while (out.length > 0 && isBlank(out.at(-1))) out.pop()
    out.push(fence.char.repeat(fence.length))
  }
  return out.join('\n')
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
function slugger() {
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

// GitHub-style anchors for `targets` (heading lines in `body`, in document order),
// counting every heading before them as GitHub does.
function anchorsFor(leadHeadings, body, targets) {
  const slug = slugger()
  for (const text of leadHeadings) slug(text)
  const anchors = new Map()
  let next = 0
  lexer.walkTokens(lexer.lexer(body), (token) => {
    if (token.type !== 'heading') return
    const anchor = slug(plainText(token.tokens))
    if (next < targets.length && token.raw.trim() === targets[next]) anchors.set(targets[next++], anchor)
  })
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
    let body = String(note.body ?? '').replace(/\r\n?/g, '\n')
    for (const link of parseLinks(body).reverse()) {
      body = body.slice(0, link.from) + escapeText(linkText(link.target, link.alias)) + body.slice(link.to)
    }
    let unreadable = false
    let removed = false
    const render = (text, level) => {
      const stripped = stripUnsafe(renderToolBlocks(text, () => (unreadable = true)))
      removed ||= stripped.removed
      return tidy(shiftHeadings(setextToAtx(stripped.text), level))
    }
    const done = () => {
      if (unreadable) warn(note.id, `"${title}": a tool block could not be read`)
      if (removed) warn(note.id, `"${title}": some HTML or images were removed`)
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
  if (summaryText) section('Executive summary', summaryText)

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
    section('Findings', blocks.join('\n\n'))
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
