import { marked } from 'marked'
import { sanitizeHtml } from '../utils/htmlSanitizer.js'
import { parseFrontmatter } from '../vault/note.js'

const LOCAL_URL = /^\s*(data|blob):/i

// Rootbook never loads remote content: block remote media and open links safely.
function lockDown(html) {
  const doc = new DOMParser().parseFromString(html, 'text/html')
  for (const el of doc.body.querySelectorAll('[style]')) el.removeAttribute('style')
  for (const el of doc.body.querySelectorAll('[src], [srcset], [poster]')) {
    const src = el.getAttribute('src')
    const local = src !== null && LOCAL_URL.test(src) && !el.hasAttribute('srcset') && !el.hasAttribute('poster')
    if (local) continue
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
