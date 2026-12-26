import { frontmatterEnd, parseFrontmatter, sanitizeFileName, serializeFrontmatter, titleFromPath } from './note.js'

export const SEVERITIES = ['critical', 'high', 'medium', 'low', 'info']
export const SEVERITY_LABELS = {
  critical: 'Critical',
  high: 'High',
  medium: 'Medium',
  low: 'Low',
  info: 'Info',
}
export const STATUS_LABELS = {
  open: 'Open',
  fixed: 'Fixed',
  accepted: 'Accepted',
  'false-positive': 'False positive',
}

const SEVERITY_ALIASES = { informational: 'info' }
const STATUS_ALIASES = {
  'false positive': 'false-positive',
  'accepted risk': 'accepted',
}

const clean = (value) => (typeof value === 'string' ? value.trim().toLowerCase() : '')

export function normalizeSeverity(value) {
  const key = clean(value)
  const mapped = SEVERITY_ALIASES[key] ?? key
  return SEVERITIES.includes(mapped) ? mapped : null
}

export function normalizeStatus(value) {
  const key = clean(value)
  const mapped = STATUS_ALIASES[key] ?? key
  return Object.hasOwn(STATUS_LABELS, mapped) ? mapped : 'open'
}

export function parseCvss(value) {
  if (value === undefined || value === null || value === '') {
    return { score: null, text: null, valid: true }
  }
  const text = String(value).trim()
  if (text === '') return { score: null, text: null, valid: true }
  if (/^CVSS:(?:3\.[01]|4\.0)\//.test(text) || /^AV:/.test(text)) {
    return { score: null, text, valid: true }
  }
  if (/^\d+(\.\d+)?$/.test(text)) {
    const score = Number(text)
    if (score >= 0 && score <= 10) return { score, text, valid: true }
  }
  return { score: null, text, valid: false }
}

const DATE_FORMAT = new Intl.DateTimeFormat('en-GB', {
  day: 'numeric',
  month: 'long',
  year: 'numeric',
  timeZone: 'UTC',
})

// YAML dates are UTC midnights, so they are shown in UTC. A `YYYY-MM-DD` string must
// name a real day: `2026-02-31` would roll over to March, so it is shown as written.
export function formatDate(value) {
  if (value instanceof Date) {
    return Number.isNaN(value.getTime()) ? String(value) : DATE_FORMAT.format(value)
  }
  const text = typeof value === 'string' ? value.trim() : ''
  if (/^\d{4}-\d{2}-\d{2}$/.test(text)) {
    const date = new Date(`${text}T00:00:00Z`)
    if (!Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === text) {
      return DATE_FORMAT.format(date)
    }
  }
  return String(value)
}

// A frontmatter value as one line of text.
export function fieldValue(value) {
  if (value === undefined || value === null) return ''
  if (value instanceof Date) return formatDate(value)
  if (Array.isArray(value)) return value.map(fieldValue).filter((v) => v !== '').join(', ')
  if (typeof value === 'object') return JSON.stringify(value)
  return String(value).trim()
}

// `YYYY-MM-DD` from a Date's local parts: the app passes `new Date()`, and the user's
// day is the local one. Empty for a missing or invalid date.
export function localIsoDate(date) {
  if (!(date instanceof Date) || Number.isNaN(date.getTime())) return ''
  const pad = (n) => String(n).padStart(2, '0')
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`
}

const folderOf = (path) => {
  const index = path.lastIndexOf('/')
  return index === -1 ? '' : path.slice(0, index)
}

// Frontmatter that fails to parse still counts as a finding or engagement when
// its raw `type:` line says so, so the problem can be reported instead of hidden.
function rawType(body) {
  const match = /^---\r?\n([\s\S]*?)\r?\n---/.exec(String(body ?? ''))
  const line = match && /^type:\s*(.+?)\s*$/im.exec(match[1])
  return line ? line[1].replace(/^['"]|['"]$/g, '') : null
}

function typeOf(note, parsed) {
  const type = parsed.error ? rawType(note.body) : parsed.data.type
  const value = clean(type)
  return value === 'engagement' || value === 'finding' ? value : null
}

export function noteType(note) {
  return typeOf(note, parseFrontmatter(note.body))
}

function engagementNotes(notes) {
  return notes
    .map((note) => ({ note, parsed: parseFrontmatter(note.body) }))
    .filter(({ note, parsed }) => typeOf(note, parsed) === 'engagement' && folderOf(note.path) !== '')
    .sort((a, b) => (a.note.path < b.note.path ? -1 : a.note.path > b.note.path ? 1 : 0))
}

export function findEngagements(notes) {
  const seen = new Map()
  for (const { note, parsed } of engagementNotes(notes)) {
    const folder = folderOf(note.path)
    if (!seen.has(folder)) seen.set(folder, { note, folder, data: parsed.data })
  }
  return [...seen.values()]
}

export function engagementProblems(notes) {
  const byFolder = new Map()
  for (const { note } of engagementNotes(notes)) {
    const folder = folderOf(note.path)
    byFolder.set(folder, [...(byFolder.get(folder) ?? []), note.id])
  }
  return [...byFolder].filter(([, ids]) => ids.length > 1).map(([folder, noteIds]) => ({ folder, noteIds }))
}

function nearest(folder, engagements) {
  let best = null
  for (const engagement of engagements) {
    const f = engagement.folder
    if ((folder === f || folder.startsWith(`${f}/`)) && (!best || f.length > best.folder.length)) {
      best = engagement
    }
  }
  return best
}

export function engagementFor(noteId, notes) {
  const target = notes.find((n) => n.id === noteId)
  if (!target) return null
  return nearest(folderOf(target.path), findEngagements(notes))
}

const severityRank = (f) => (f.severity ? SEVERITIES.indexOf(f.severity) : SEVERITIES.length)

// Worst first; findings without a valid severity last.
function compareFindings(a, b) {
  return (
    severityRank(a) - severityRank(b) ||
    (b.cvss.score ?? -1) - (a.cvss.score ?? -1) ||
    a.title.localeCompare(b.title) ||
    (a.note.path < b.note.path ? -1 : a.note.path > b.note.path ? 1 : 0)
  )
}

/**
 * Every finding in the vault, worst first. The report and the findings overview both read
 * findings through this, so they agree. `engagement` is null for one outside any engagement's
 * folder, `severity` null when missing or unknown, `error` set when its fields cannot be read.
 */
export function listFindings(notes) {
  const engagements = findEngagements(notes)
  const out = []
  for (const note of notes) {
    const parsed = parseFrontmatter(note.body)
    if (typeOf(note, parsed) !== 'finding') continue
    out.push({
      note,
      data: parsed.data,
      error: parsed.error,
      title: titleFromPath(note.path),
      severity: normalizeSeverity(parsed.data.severity),
      status: normalizeStatus(parsed.data.status),
      cvss: parseCvss(parsed.data.cvss),
      engagement: nearest(folderOf(note.path), engagements),
    })
  }
  return out.sort(compareFindings)
}

export function findingsFor(engagement, notes) {
  return listFindings(notes).filter((finding) => finding.engagement?.folder === engagement.folder)
}

const STATUS_LINE = /^(status[ \t]*:)[^\r\n]*?([ \t]+#[^\r\n]*)?(?=\r?$)/m
const withoutStatus = (data) => JSON.stringify(Object.entries(data).filter(([key]) => key !== 'status'))

/**
 * The finding's text with its `status:` line changed, or added, and nothing else touched.
 * Null when that cannot be done safely (fields written in an unusual way): the result is read
 * back, and must be the same finding but for its status.
 */
export function setFindingStatus(body, status) {
  const text = String(body ?? '')
  const end = frontmatterEnd(text)
  const before = parseFrontmatter(text)
  if (end === 0 || before.error) return null
  const fields = text.slice(0, end)
  const newline = fields.startsWith('---\r\n') ? '\r\n' : '\n'
  const changed = STATUS_LINE.test(fields)
    ? fields.replace(STATUS_LINE, (_line, key, comment = '') => `${key} ${status}${comment}`)
    : fields.replace(/---[ \t]*(?:\r?\n)?$/, (close) => `status: ${status}${newline}${close}`)
  const result = changed + text.slice(end)
  const after = parseFrontmatter(result)
  const same = !after.error && clean(after.data.type) === 'finding' && after.data.status === status &&
    after.content === before.content && withoutStatus(after.data) === withoutStatus(before.data)
  return same ? result : null
}

export function engagementFolderName(client, date) {
  const name = sanitizeFileName(client)
  // Punctuation-only names ("???" becomes "-") carry no client, so fall back too.
  const usable = name !== 'Untitled' && /[\p{L}\p{N}]/u.test(name)
  const base = usable ? name : 'Engagement'
  const month = localIsoDate(date).slice(0, 7)
  return month ? `${base} ${month}` : base
}

export function engagementTemplate({ client, title = 'Penetration test', tester = '', date }) {
  const data = {
    type: 'engagement',
    client,
    title,
    tester,
    start: localIsoDate(date),
    end: '',
    version: '1.0',
    scope: [],
  }
  const body = [
    '## Executive summary',
    '',
    '## Scope and approach',
    '',
    '## Out of scope',
    '',
    '## Notes',
    '',
  ].join('\n')
  return serializeFrontmatter(data, `\n${body}`)
}

export function findingTemplate() {
  const data = { type: 'finding', severity: 'medium', status: 'open', affected: '', cvss: '' }
  const body = ['Description', 'Impact', 'Steps to reproduce', 'Evidence', 'Recommendation', 'References']
    .map((h) => `## ${h}\n`)
    .join('\n')
  return serializeFrontmatter(data, `\n${body}`)
}
