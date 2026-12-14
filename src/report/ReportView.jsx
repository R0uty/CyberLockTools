import React, { useLayoutEffect, useMemo, useRef } from 'react'
import { findEngagements } from '../vault/engagement.js'
import { renderPreview } from '../shell/previewHtml.js'
import { FINDING_TITLE, REPORT_HEADINGS, buildReport, slugger } from './buildReport.js'
import '../styles/pages/Report.css'

// The brief asks for this helper to live (and be exported) here.
// eslint-disable-next-line react-refresh/only-export-components
export function downloadMarkdown(markdown, fileName) {
  const url = URL.createObjectURL(new Blob([markdown], { type: 'text/markdown' }))
  const link = document.createElement('a')
  link.href = url
  link.download = fileName
  document.body.appendChild(link)
  link.click()
  link.remove()
  setTimeout(() => URL.revokeObjectURL(url), 0)
}

const HEADINGS = 'h1, h2, h3, h4, h5, h6'

export default function ReportView({ engagementNote, notes, today }) {
  const articleRef = useRef(null)

  // findEngagements parses every note: run it once per change of notes.
  const engagement = useMemo(
    () => (engagementNote ? findEngagements(notes).find((e) => e.note.id === engagementNote.id) ?? null : null),
    [engagementNote, notes],
  )
  const report = useMemo(
    () => (engagement ? buildReport({ engagement, notes, today: today ?? new Date() }) : null),
    [engagement, notes, today],
  )
  const html = useMemo(() => (report ? renderPreview(report.markdown) : ''), [report])

  // marked gives headings no id: add the ones the contents list links to.
  useLayoutEffect(() => {
    const root = articleRef.current
    if (!root) return
    const slug = slugger()
    for (const heading of root.querySelectorAll(HEADINGS)) heading.id = slug(heading.textContent)
    // Print page breaks: the builder's own top-level headings only, found by what
    // the builder writes (never by slug, which a summary heading can take first).
    let inFindings = false
    for (const heading of root.children) {
      heading.classList.remove('rb-report__break', 'rb-report__finding')
      const text = heading.textContent.trim()
      if (heading.tagName === 'H2') {
        inFindings = text === REPORT_HEADINGS.findings
        if (inFindings || text === REPORT_HEADINGS.summary) heading.classList.add('rb-report__break')
      } else if (inFindings && heading.tagName === 'H3' && FINDING_TITLE.test(text)) {
        heading.classList.add('rb-report__finding')
      }
    }
  }, [html])

  if (!engagement || !report) {
    return <p className="rb-main__placeholder">This engagement no longer exists</p>
  }

  // The preview opens every link in a new tab; contents links scroll in the page instead.
  const onClick = (event) => {
    const link = event.target.closest?.('a[href^="#"]')
    if (!link) return
    event.preventDefault()
    let id = link.getAttribute('href').slice(1)
    try {
      id = decodeURIComponent(id)
    } catch {
      // keep the raw fragment
    }
    const target = [...event.currentTarget.querySelectorAll(HEADINGS)].find((h) => h.id === id)
    target?.scrollIntoView({ block: 'start' })
  }

  return (
    <div className="rb-report-page">
      <div className="rb-report__toolbar">
        <button type="button" className="rb-button" onClick={() => window.print()}>
          Print / Save as PDF
        </button>
        <button type="button" className="rb-button" onClick={() => downloadMarkdown(report.markdown, report.fileName)}>
          Download Markdown
        </button>
      </div>
      {report.warnings.length > 0 && (
        <ul className="rb-report__warnings" aria-label="Report warnings">
          {report.warnings.map((warning, i) => (
            <li key={`${warning.noteId}-${i}`}>{warning.text}</li>
          ))}
        </ul>
      )}
      <article
        ref={articleRef}
        className="rb-report rb-note__preview"
        onClick={onClick}
        dangerouslySetInnerHTML={{ __html: html }}
      />
    </div>
  )
}
