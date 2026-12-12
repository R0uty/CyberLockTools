import { marked } from 'marked'
import { sanitizeHtml } from '../utils/htmlSanitizer.js'
import { parseFrontmatter } from '../vault/note.js'
import { parseLinks, WIKILINK } from '../vault/links.js'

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
function lockDown(html, resolve) {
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
  linkify(doc, resolve)
  return doc.body.innerHTML
}

const SKIP_LINKIFY = 'code, pre, a'

// Turns [[links]] in text nodes into inert anchors. The text goes in with
// textContent, so link text from a note never becomes markup.
function linkify(doc, resolve) {
  const walker = doc.createTreeWalker(doc.body, NodeFilter.SHOW_TEXT)
  const nodes = []
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    if (node.nodeValue.includes('[[') && !node.parentElement?.closest(SKIP_LINKIFY)) nodes.push(node)
  }
  for (const node of nodes) {
    const text = node.nodeValue
    const matches = [...text.matchAll(new RegExp(WIKILINK.source, 'g'))].filter((m) => m[1].trim())
    if (matches.length === 0) continue
    const fragment = doc.createDocumentFragment()
    let last = 0
    for (const m of matches) {
      if (m.index > last) fragment.append(text.slice(last, m.index))
      const a = doc.createElement('a')
      a.className = resolve && !resolve(m[1]) ? 'rb-wikilink rb-wikilink--missing' : 'rb-wikilink'
      a.setAttribute('data-link', m[1])
      a.setAttribute('role', 'link')
      a.setAttribute('tabindex', '0')
      a.textContent = m[3] ?? m[0].slice(2, -2)
      fragment.append(a)
      last = m.index + m[0].length
    }
    if (last < text.length) fragment.append(text.slice(last))
    node.replaceWith(fragment)
  }
}

// Escape markup characters inside real links, so raw HTML or emphasis in link
// text reaches the text-node pass as plain text.
function protectLinks(content) {
  const links = parseLinks(content)
  let result = content
  for (const link of links.reverse()) {
    const escaped = result
      .slice(link.from, link.to)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/[\\`*_~]/g, '\\$&')
    result = result.slice(0, link.from) + escaped + result.slice(link.to)
  }
  return result
}

export function renderPreview(body, { resolve } = {}) {
  const content = protectLinks(parseFrontmatter(body).content)
  return lockDown(sanitizeHtml(marked(content)), resolve)
}
