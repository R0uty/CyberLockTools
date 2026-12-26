import { SEVERITIES } from '../vault/engagement.js'
import { serializeFrontmatter } from '../vault/note.js'
import { escapeText, fence, htmlToMarkdown, inlineCode } from './text.js'

const MAX_MESSAGE = 4000

const field = (el, tag) => [...el.children].find((child) => child.tagName === tag)
const text = (el, tag) => field(el, tag)?.textContent.trim() ?? ''
const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`

const severityOf = (issue) => {
  const value = text(issue, 'severity').toLowerCase()
  return SEVERITIES.includes(value) ? value : 'info'
}
const addressOf = (issue) => `${text(issue, 'host')}${text(issue, 'location') || text(issue, 'path')}`

function message(el) {
  if (!el) return ''
  let value = el.textContent
  if (el.getAttribute('base64') === 'true') {
    try {
      value = new TextDecoder().decode(Uint8Array.from(atob(value.trim()), (c) => c.charCodeAt(0)))
    } catch {
      return ''
    }
  }
  return value.length > MAX_MESSAGE
    ? `${value.slice(0, MAX_MESSAGE)}\n… ${value.length - MAX_MESSAGE} more characters left out`
    : value
}

function finding(issues) {
  const [first] = issues
  const part = (tag) => htmlToMarkdown(text(first, tag))
  const addresses = [...new Set(issues.map(addressOf))]
  const hosts = [...new Set(issues.map((issue) => text(issue, 'host')).filter(Boolean))]
  const exchange = field(first, 'requestresponse')
  const [request, response] = ['request', 'response'].map((tag) => (exchange ? message(field(exchange, tag)) : ''))
  const sections = [
    ['Description', [part('issueBackground'), part('issueDetail')]],
    ['Impact', []],
    ['Steps to reproduce', []],
    ['Evidence', [
      `Reported by Burp Suite, confidence: ${escapeText(text(first, 'confidence') || 'not given').toLowerCase()}.`,
      addresses.map((address) => `- ${inlineCode(address)}`).join('\n'),
      addresses.length > 1 && (request || response) && `The details above and the messages below are from ${inlineCode(addresses[0])}.`,
      request.trim() && `Request:\n\n${fence(request)}`,
      response.trim() && `Response:\n\n${fence(response)}`,
    ]],
    ['Recommendation', [part('remediationBackground'), part('remediationDetail')]],
    ['References', [part('references'), part('vulnerabilityClassifications')]],
  ]
  const severity = SEVERITIES.find((s) => issues.some((issue) => severityOf(issue) === s))
  const affected = addresses.length === 1 ? addresses[0] : hosts.join(', ')
  const body = sections.map(([title, parts]) => [`## ${title}`, ...parts.filter(Boolean)].join('\n\n')).join('\n\n')
  return {
    name: text(first, 'name') || 'Burp issue',
    severity,
    body: serializeFrontmatter({ type: 'finding', severity, status: 'open', affected, cvss: '' }, `\n${body}\n`),
    hasMessages: Boolean(request.trim() || response.trim()),
  }
}

/** One finding per type of issue, most severe first. */
export function parseBurp(root) {
  const all = [...root.children].filter((el) => el.tagName === 'issue')
  const real = all.filter((issue) => text(issue, 'severity').toLowerCase() !== 'false positive')
  if (real.length === 0) throw new Error('This Burp report has no issues to import.')
  const groups = new Map()
  for (const issue of real) {
    const key = `${text(issue, 'type')}\n${text(issue, 'name')}`
    groups.set(key, [...(groups.get(key) ?? []), issue])
  }
  const notes = [...groups.values()].map(finding).sort((a, b) => SEVERITIES.indexOf(a.severity) - SEVERITIES.indexOf(b.severity))
  const dropped = all.length - real.length
  return {
    kind: 'burp',
    notes,
    summary: `A Burp report: ${plural(real.length, 'issue')} of ${plural(notes.length, 'type')}. Each type becomes one finding.`,
    leftOut: dropped > 0 ? `${plural(dropped, 'issue')} marked as false positive in Burp will be left out.` : '',
    warning: notes.some((note) => note.hasMessages)
      ? 'The findings include requests and responses, which can hold passwords or session cookies. Check them before you share a report.'
      : '',
  }
}
