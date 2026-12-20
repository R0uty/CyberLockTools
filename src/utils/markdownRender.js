import { marked } from 'marked'
import { sanitizeHtml } from './htmlSanitizer'

// Markdown to sanitized HTML source, exactly as the Markdown Preview page shows it.
export function renderMarkdown(md) {
  return sanitizeHtml(marked(md))
}

const LOCAL_IMAGE = /^\s*(data|blob):/i

// For showing rendered HTML in the app: an image that would load from a web address shows its
// placeholder instead, so viewing it tells no server anything. Only data: and blob: images load.
export function blockRemoteImages(html) {
  const doc = new DOMParser().parseFromString(html, 'text/html')
  for (const img of doc.body.querySelectorAll('img')) {
    img.removeAttribute('srcset')
    if (LOCAL_IMAGE.test(img.getAttribute('src') ?? '')) continue
    img.removeAttribute('src')
    img.setAttribute('alt', '[remote image blocked]')
  }
  return doc.body.innerHTML
}
