import React, { useLayoutEffect, useMemo, useRef, useState } from 'react'
import { findEngagements } from '../vault/engagement.js'
import { createZip } from '../export/zip.js'
import { useNoteImages } from '../shell/useNoteImages.js'
import { IMAGE_FOLDER, collectImages, imageNamesIn } from '../vault/images.js'
import { renderPreview } from '../shell/previewHtml.js'
import { FINDING_TITLE, REPORT_HEADINGS, buildReport, slugger } from './buildReport.js'
import '../styles/pages/Report.css'

function download(data, fileName, type) {
  const url = URL.createObjectURL(new Blob([data], { type }))
  const link = document.createElement('a')
  link.href = url
  link.download = fileName
  document.body.appendChild(link)
  link.click()
  link.remove()
  setTimeout(() => URL.revokeObjectURL(url), 0)
}

const HEADINGS = 'h1, h2, h3, h4, h5, h6'

export default function ReportView({ engagementNote, notes, store, today }) {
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
  const markdown = report?.markdown ?? ''
  const vaultId = engagementNote?.vaultId
  const { urlFor, loading } = useNoteImages(store, vaultId, markdown)
  const [downloadError, setDownloadError] = useState('')
  const html = useMemo(() => renderPreview(markdown, { imageUrl: store ? urlFor : undefined }), [markdown, store, urlFor])
  const missing = loading ? 0 : [...imageNamesIn(markdown)].filter((name) => !urlFor(name)).length
  const warnings = missing > 0
    ? [...report.warnings, { noteId: null, text: `${missing} ${missing === 1 ? 'image' : 'images'} could not be found or read` }]
    : report?.warnings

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

  // With images, the Markdown goes in a zip beside them, so it shows what the PDF shows.
  const downloadReport = async () => {
    setDownloadError('')
    try {
      const { images } = store ? await collectImages(store, vaultId, [{ body: markdown }]) : { images: [] }
      if (images.length === 0) {
        download(markdown, report.fileName, 'text/markdown')
        return
      }
      const files = images.map(({ name, data }) => ({ name: `${IMAGE_FOLDER}/${name}`, data }))
      download(createZip([{ name: report.fileName, data: markdown }, ...files]), report.fileName.replace(/\.md$/, '.zip'), 'application/zip')
    } catch (err) {
      setDownloadError(`Could not download the report: ${err?.message || 'unknown error'}`)
    }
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
        <button type="button" className="rb-button" onClick={() => window.print()} disabled={loading}>
          Print / Save as PDF
        </button>
        <button type="button" className="rb-button" onClick={downloadReport} disabled={loading}>
          Download Markdown
        </button>
        {loading && <span role="status">Loading images…</span>}
      </div>
      {downloadError && <p className="rb-error rb-main__error" role="alert">{downloadError}</p>}
      {warnings.length > 0 && (
        <ul className="rb-report__warnings" aria-label="Report warnings">
          {warnings.map((warning, i) => (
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
