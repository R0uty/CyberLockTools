import { dump, load } from 'js-yaml'

const MAX_NAME_LENGTH = 120
// Path and OS-reserved characters, plus #, [ and ], which would break a [[link]] to the note.
const RESERVED_RUN = /\s*[\\/:*?"<>|#[\]]+\s*/g
const FRONTMATTER = /^---\r?\n(?:([\s\S]*?)\r?\n)?---[ \t]*(?:\r?\n|$)/

export function sanitizeFileName(name) {
  const cleaned = String(name ?? '')
    .replace(RESERVED_RUN, (run) => (/\s/.test(run) ? ' - ' : '-'))
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, MAX_NAME_LENGTH)
    .trim()
  return cleaned || 'Untitled'
}

export function normalizePath(path) {
  const segments = String(path ?? '')
    .replace(/\\/g, '/')
    .split('/')
    .map((segment) => segment.trim())
    .filter(Boolean)
  if (segments.length === 0 || segments.some((s) => s === '.' || s === '..')) {
    throw new Error('Invalid path')
  }
  const joined = segments.join('/')
  return /\.md$/i.test(joined) ? joined : `${joined}.md`
}

export function titleFromPath(path) {
  const last = String(path ?? '').split('/').pop()
  return last.replace(/\.md$/i, '')
}

// Length of the leading frontmatter block, or 0 when there is none.
export function frontmatterEnd(text) {
  return FRONTMATTER.exec(text)?.[0].length ?? 0
}

export function parseFrontmatter(body) {
  const text = String(body ?? '')
  const match = FRONTMATTER.exec(text)
  if (!match) return { data: {}, content: text, error: null }
  const content = text.slice(match[0].length)
  try {
    const parsed = load(match[1] ?? '')
    const data = parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {}
    return { data, content, error: null }
  } catch (err) {
    return { data: {}, content, error: err.message || 'Invalid frontmatter' }
  }
}

export function serializeFrontmatter(data, content) {
  if (!data || Object.keys(data).length === 0) return content
  return `---\n${dump(data)}---\n${content}`
}

export function createNote({ vaultId, path, body = '', id }) {
  const now = new Date().toISOString()
  return {
    id: id ?? crypto.randomUUID(),
    vaultId,
    path,
    body,
    createdAt: now,
    updatedAt: now,
  }
}
