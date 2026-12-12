import { marked } from 'marked'
import { sanitizeHtml } from './htmlSanitizer'

// Markdown to sanitized HTML source, exactly as the Markdown Preview page shows it.
export function renderMarkdown(md) {
  return sanitizeHtml(marked(md))
}
