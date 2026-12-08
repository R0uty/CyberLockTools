import { marked } from 'marked'
import { sanitizeHtml } from '../utils/htmlSanitizer.js'
import { parseFrontmatter } from '../vault/note.js'

const LOCAL_URL = /^\s*(data|blob):/i

// Elements that can fetch, restyle the app, or submit data. Removed with their content.
const BLOCKED_ELEMENTS = 'style, link, form, meta, base, iframe, frame, frameset, object, embed, applet'

// Attributes that load or send to a URL. `href` on <a> and local `src` on <img> are handled below.
const URL_ATTRIBUTES = new Set([
  'style',
  'background',
  'action',
  'formaction',
  'poster',
  'srcset',
  'cite',
  'longdesc',
  'ping',
  'xlink:href',
  'lowsrc',
  'dynsrc',
  'data',
  'codebase',
  'manifest',
  'profile',
  'usemap',
])

// `src` is left for the media pass below, which keeps it only on <img> with a data: or blob: source.
function stripAttributes(el) {
  for (const { name } of [...el.attributes]) {
    const lower = name.toLowerCase()
    const isHref = lower === 'href' || lower.endsWith(':href')
    if (isHref && el.tagName === 'A' && lower === 'href') continue
    if (URL_ATTRIBUTES.has(lower) || lower.startsWith('on') || isHref) el.removeAttribute(name)
  }
}

// Rootbook never loads remote content: block remote media and open links safely.
function lockDown(html) {
  const doc = new DOMParser().parseFromString(html, 'text/html')
  for (const el of doc.body.querySelectorAll(BLOCKED_ELEMENTS)) el.remove()
  for (const el of doc.body.querySelectorAll('*')) stripAttributes(el)
  for (const el of doc.body.querySelectorAll('[src], [srcset], [poster]')) {
    const src = el.getAttribute('src')
    const local = src !== null && LOCAL_URL.test(src) && !el.hasAttribute('srcset') && !el.hasAttribute('poster')
    if (local) {
      // Only <img> may keep a src, and only a local one.
      if (el.tagName !== 'IMG') el.removeAttribute('src')
      continue
    }
    if (el.tagName === 'IMG') {
      el.removeAttribute('src')
      el.removeAttribute('srcset')
      el.setAttribute('alt', '[remote image blocked]')
    } else {
      el.remove()
    }
  }
  for (const a of doc.body.querySelectorAll('a[href]')) {
    a.setAttribute('target', '_blank')
    a.setAttribute('rel', 'noopener noreferrer')
  }
  return doc.body.innerHTML
}

export function renderPreview(body) {
  return lockDown(sanitizeHtml(marked(parseFrontmatter(body).content)))
}
