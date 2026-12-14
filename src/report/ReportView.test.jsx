/* @vitest-environment jsdom */
import React from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import ReportView from './ReportView.jsx'
import { buildReport } from './buildReport.js'
import { findEngagements } from '../vault/engagement.js'
import { renderPreview } from '../shell/previewHtml.js'

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

const TODAY = new Date(2026, 11, 14)
const DIR = 'Acme 2026-12'
const note = (id, path, body) => ({ id, path, body })
const engagementNote = note('eng', `${DIR}/Engagement.md`, `---
type: engagement
client: Acme
title: Web test
tester: Jane
start: 2026-12-01
end: 2026-12-12
scope:
  - app.acme.test
---
## Executive summary
All good.
`)
const notes = [
  engagementNote,
  note('f1', `${DIR}/Findings/SQL injection.md`, '---\ntype: finding\nseverity: critical\nstatus: open\n---\n## Description\nBad.\n'),
  note('f2', `${DIR}/Findings/Odd.md`, '---\ntype: finding\n---\n## Description\nNo severity.\n'),
]
const built = () => buildReport({ engagement: findEngagements(notes)[0], notes, today: TODAY })
const view = (props = {}) => render(<ReportView engagementNote={engagementNote} notes={notes} today={TODAY} {...props} />)
const withoutIds = (html) => html.replace(/ (?:id|class)="[^"]*"/g, '')

describe('ReportView', () => {
  it('renders the same Markdown the download carries', () => {
    const { container } = view()
    const article = container.querySelector('.rb-report')
    expect(withoutIds(article.innerHTML)).toBe(renderPreview(built().markdown))
  })

  it('prints through window.print', () => {
    const print = vi.spyOn(window, 'print').mockImplementation(() => {})
    view()
    fireEvent.click(screen.getByRole('button', { name: 'Print / Save as PDF' }))
    expect(print).toHaveBeenCalledTimes(1)
  })

  it('downloads the built Markdown under the built file name', async () => {
    const create = vi.fn(() => 'blob:report')
    const revoke = vi.fn()
    URL.createObjectURL = create
    URL.revokeObjectURL = revoke
    let name = null
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function click() { name = this.download })
    view()
    fireEvent.click(screen.getByRole('button', { name: 'Download Markdown' }))
    const blob = create.mock.calls[0][0]
    expect(blob.type).toBe('text/markdown')
    expect(await blob.text()).toBe(built().markdown)
    expect(name).toBe(built().fileName)
    await new Promise((resolve) => setTimeout(resolve, 5))
    expect(revoke).toHaveBeenCalledWith('blob:report')
  })

  it('lists each warning', () => {
    const { container } = view()
    const list = container.querySelector('.rb-report__warnings')
    const warnings = built().warnings
    expect(warnings.length).toBeGreaterThan(0)
    for (const warning of warnings) expect(list.textContent).toContain(warning.text)
  })

  it('shows no warnings list when there are none', () => {
    const full = note('f3', `${DIR}/Findings/Full.md`, '---\ntype: finding\nseverity: low\nstatus: open\naffected: app.acme.test\n---\n## Description\nD.\n## Impact\nI.\n## Steps to reproduce\nS.\n## Evidence\nE.\n## Recommendation\nR.\n')
    const clean = [engagementNote, full]
    const { container } = view({ notes: clean })
    expect(container.querySelector('.rb-report__warnings')).toBeNull()
  })

  it('says so when the engagement is gone', () => {
    view({ engagementNote: null })
    expect(screen.getByText('This engagement no longer exists')).toBeTruthy()
  })

  it('scrolls to a finding from its contents entry', () => {
    const scrolled = []
    Element.prototype.scrollIntoView = function scroll() { scrolled.push(this) }
    const { container } = view()
    const link = [...container.querySelectorAll('.rb-report a[href^="#"]')].find((a) => a.textContent.includes('F-01'))
    expect(link).toBeTruthy()
    const proceeded = fireEvent.click(link)
    expect(proceeded).toBe(false)
    expect(scrolled).toHaveLength(1)
    expect(scrolled[0].tagName).toBe('H3')
    expect(scrolled[0].textContent).toContain('F-01')
  })

  it('marks only the builder\'s own headings for print page breaks', () => {
    const eng = note('eng', `${DIR}/Engagement.md`, `---
type: engagement
client: Acme
---
## Executive summary
### Findings
Mine.
### Key points
> ## Findings
> quoted
### F-99 Not a finding
`)
    const all = [eng, ...notes.slice(1)]
    const { container } = view({ engagementNote: eng, notes: all })
    const marked = (cls) => [...container.querySelectorAll(`.${cls}`)].map((el) => `${el.tagName} ${el.textContent}`)
    expect(marked('rb-report__break')).toEqual(['H2 Executive summary', 'H2 Findings'])
    expect(marked('rb-report__finding')).toEqual(['H3 F-01 SQL injection', 'H3 F-02 Odd'])
  })

  it('does not mark a report with no findings or summary', () => {
    const eng = note('eng', `${DIR}/Engagement.md`, '---\ntype: engagement\nclient: Acme\n---\n## Scope and approach\nX\n')
    const { container } = view({ engagementNote: eng, notes: [eng] })
    expect(container.querySelector('.rb-report__break')).toBeNull()
    expect(container.querySelector('.rb-report__finding')).toBeNull()
  })
})
