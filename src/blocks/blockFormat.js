import { JSON_SCHEMA, dump, load } from 'js-yaml'

// A tool block is a fenced code block whose info string is `tool:<slug>` and
// whose body is YAML `{ input, output }`. The body is data: it is parsed with
// JSON_SCHEMA and never evaluated.

const SLUG_INFO = /^tool:([a-z0-9][a-z0-9-]*)\s*$/
const isMapping = (v) => v !== null && typeof v === 'object' && !Array.isArray(v)

export function fenceFor(text) {
  const runs = String(text).match(/`+/g) || []
  const longest = runs.reduce((max, run) => Math.max(max, run.length), 0)
  return '`'.repeat(Math.max(3, longest + 1))
}

export function serializeBlock(slug, { input, output }) {
  let body = dump({ input, output }, { schema: JSON_SCHEMA, lineWidth: -1, noRefs: true }).replace(/\n$/, '')
  // Output ending in blank lines is dumped as a keep-chomped (`|+`) scalar. A
  // reader takes the lines between the fences joined by "\n", which drops the
  // last newline, so one extra newline keeps the blank lines intact.
  if (body.endsWith('\n')) body += '\n'
  const fence = fenceFor(body)
  return `${fence}tool:${slug}\n${body}\n${fence}`
}

export function parseBlockBody(body) {
  let data
  try {
    data = load(body, { schema: JSON_SCHEMA })
  } catch (err) {
    return { ok: false, error: `Block text is not valid YAML: ${err?.message ?? err}` }
  }
  if (data === null || data === undefined) return { ok: true, input: {}, output: '' }
  if (!isMapping(data)) return { ok: false, error: 'Block text must be a mapping' }
  const input = data.input ?? {}
  if (!isMapping(input)) return { ok: false, error: 'input must be a mapping' }
  const output = data.output ?? ''
  if (typeof output !== 'string') return { ok: false, error: 'output must be text' }
  return { ok: true, input, output }
}

export function parseInfo(info) {
  const match = SLUG_INFO.exec(String(info).trim())
  return match ? match[1] : null
}
