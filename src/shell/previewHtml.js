import { Marked } from 'marked'
import { sanitizeHtml } from '../utils/htmlSanitizer.js'
import { parseFrontmatter } from '../vault/note.js'
import { WIKILINK } from '../vault/links.js'
import { imageNameFromHref } from '../vault/images.js'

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
function lockDown(html, resolve, imageUrl) {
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
    const stored = el.tagName === 'IMG' && !el.hasAttribute('srcset') ? imageNameFromHref(src) : null
    if (stored) {
      const url = imageUrl?.(stored)
      if (url) {
        el.setAttribute('src', url)
      } else {
        const note = doc.createElement('span')
        note.className = 'rb-image-note'
        note.textContent = url === undefined && imageUrl ? '[loading image…]' : '[image not found]'
        el.replaceWith(note)
      }
    } else if (el.tagName === 'IMG') {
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
  unforgeLinks(doc)
  restoreTaskBoxes(doc)
  linkify(doc, resolve)
  return doc.body.innerHTML
}

// Task state is shown with read-only boxes. Every <input> from the note is removed;
// the boxes are rebuilt from the marker spans that wikiMarked emits for task items.
// A forged marker can only produce a disabled checkbox.
function restoreTaskBoxes(doc) {
  for (const el of doc.body.querySelectorAll('input')) el.remove()
  for (const marker of doc.body.querySelectorAll('span[data-rb-task]')) {
    const box = doc.createElement('input')
    box.setAttribute('type', 'checkbox')
    box.setAttribute('disabled', '')
    if (marker.getAttribute('data-rb-task') === 'done') box.setAttribute('checked', '')
    marker.replaceWith(box)
  }
}

// Only linkify may make wiki links: strip their marks from HTML that came from the note.
function unforgeLinks(doc) {
  for (const el of doc.body.querySelectorAll('[data-link]')) el.removeAttribute('data-link')
  for (const el of doc.body.querySelectorAll('[class*="rb-wikilink"]')) {
    for (const name of [...el.classList]) {
      if (name.startsWith('rb-wikilink')) el.classList.remove(name)
    }
    if (!el.classList.length) el.removeAttribute('class')
  }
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

const escapeHtml = (text) => text
  .replace(/&/g, '&amp;')
  .replace(/</g, '&lt;')
  .replace(/>/g, '&gt;')
  .replace(/"/g, '&quot;')

// A private instance, so the shared `marked` used elsewhere is untouched. Inline
// tokenizers never run in code blocks or code spans, so marked alone decides what
// is code. The extension keeps [[link]] text as one plain-text token (no HTML,
// no emphasis); linkify then turns it into an anchor.
const wikiMarked = new Marked({
  renderer: {
    checkbox: ({ checked }) => `<span data-rb-task="${checked ? 'done' : 'open'}"></span> `,
  },
  extensions: [{
    name: 'wikilink',
    level: 'inline',
    start: (src) => src.indexOf('[['),
    tokenizer(src) {
      const match = new RegExp(`^(?:${WIKILINK.source})`).exec(src)
      // A backtick may open a code span that marked would pair with a later one; leave it to marked.
      if (match && !match[0].includes('`')) return { type: 'wikilink', raw: match[0], text: match[0] }
      return undefined
    },
    renderer: (token) => escapeHtml(token.text),
  }],
})

// `imageUrl(name)` gives a stored image's object URL, null when there is none, or undefined while it loads.
export function renderPreview(body, { resolve, imageUrl } = {}) {
  return lockDown(sanitizeHtml(wikiMarked.parse(parseFrontmatter(body).content)), resolve, imageUrl)
}
