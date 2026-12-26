import React, { useMemo, useState } from 'react'
import { SEVERITIES, SEVERITY_LABELS, STATUS_LABELS, fieldValue, listFindings } from '../vault/engagement.js'
import '../styles/shell/findings.css'

const UNRATED = 'unrated'
const LABELS = { ...SEVERITY_LABELS, [UNRATED]: 'Unrated' }
const NO_ENGAGEMENT = ':none'
const FALSE_POSITIVE = 'false-positive'

// '' means no choice made. An engagement is chosen by its note's id.
const NO_FILTERS = { severity: '', status: '', engagement: '' }

const severityOf = (finding) => finding.severity ?? UNRATED

// Every finding in the open vault; `filters` live in the Shell, so they survive opening a note.
export default function FindingsView({ notes, filters = NO_FILTERS, onFiltersChange, onOpenNote, onOpenReport, onStatusChange }) {
  const findings = useMemo(() => listFindings(notes), [notes])
  const engagements = useMemo(() => {
    const byId = new Map(findings.filter((f) => f.engagement).map((f) => [f.engagement.note.id, f.engagement]))
    return [...byId.values()].sort((a, b) => a.folder.localeCompare(b.folder))
  }, [findings])
  // Note id -> the status being saved.
  const [saving, setSaving] = useState({})
  // Findings whose status was changed here. They stay listed until a filter changes or the view closes, so a row
  // never disappears from under the picker.
  const [changed, setChanged] = useState(() => new Set())
  const [message, setMessage] = useState('')
  const loose = findings.some((f) => !f.engagement)

  if (findings.length === 0) {
    return (
      <p className="rb-main__placeholder">
        No findings in this vault yet. New finding adds one to an engagement, and Import… reads Burp issues.
      </p>
    )
  }

  // A chosen engagement may have been deleted, or lost its last finding, since.
  const known = filters.engagement === NO_ENGAGEMENT ? loose : engagements.some((e) => e.note.id === filters.engagement)
  const engagement = known ? filters.engagement : ''
  const applyFilters = (next) => {
    setChanged(new Set())
    setMessage('')
    onFiltersChange(next)
  }
  const set = (change) => applyFilters({ ...NO_FILTERS, ...filters, engagement, ...change })

  const inFilters = (f, status) => (filters.status ? status === filters.status : status !== FALSE_POSITIVE)
  const changeStatus = async (finding, status) => {
    const { id } = finding.note
    setMessage('')
    setChanged((current) => new Set(current).add(id))
    setSaving((current) => ({ ...current, [id]: status }))
    const saved = await onStatusChange(finding, status)
    // A later choice for the same finding is still being saved.
    setSaving(({ [id]: latest, ...rest }) => (latest === undefined || latest === status ? rest : { ...rest, [id]: latest }))
    if (!saved) return
    const stays = inFilters(finding, status) ? '' : ' It stays listed until you change a filter or leave this list.'
    setMessage(`“${finding.title}” is now ${STATUS_LABELS[status].toLowerCase()}.${stays}`)
  }

  const inEngagement = findings.filter((f) => !engagement || (f.engagement?.note.id ?? NO_ENGAGEMENT) === engagement)
  const inStatus = inEngagement.filter((f) => inFilters(f, f.status))
  const countOf = (severity) => inStatus.filter((f) => severityOf(f) === severity).length
  const shown = inEngagement.filter(
    (f) => changed.has(f.note.id) || (inFilters(f, f.status) && (!filters.severity || severityOf(f) === filters.severity)),
  )
  const hidden = filters.status ? 0 : inEngagement.filter((f) => f.status === FALSE_POSITIVE && !changed.has(f.note.id)).length
  const choices = [...SEVERITIES, UNRATED].filter((s) => s !== UNRATED || filters.severity === UNRATED || countOf(UNRATED) > 0)

  return (
    <section className="rb-findings" aria-label="Findings">
      <div className="rb-findings__severities" role="group" aria-label="Severity">
        {[['', 'All', inStatus.length], ...choices.map((s) => [s, LABELS[s], countOf(s)])].map(([value, label, count]) => (
          <button
            key={value}
            type="button"
            className={`rb-findings__choice${value ? ` is-${value}` : ''}`}
            aria-pressed={filters.severity === value}
            onClick={() => set({ severity: value })}
          >
            {`${label} ${count}`}
          </button>
        ))}
      </div>
      <div className="rb-findings__filters">
        <label>
          <span>Status</span>
          <select value={filters.status} onChange={(event) => set({ status: event.target.value })}>
            <option value="">All but false positives</option>
            {Object.entries(STATUS_LABELS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
          </select>
        </label>
        <label>
          <span>Engagement</span>
          <select value={engagement} onChange={(event) => set({ engagement: event.target.value })}>
            <option value="">All</option>
            {engagements.map((e) => <option key={e.note.id} value={e.note.id}>{e.folder}</option>)}
            {loose && <option value={NO_ENGAGEMENT}>No engagement</option>}
          </select>
        </label>
        {engagement && engagement !== NO_ENGAGEMENT && (
          <button type="button" className="rb-button" onClick={() => onOpenReport(engagement)}>Open report</button>
        )}
      </div>
      <p className="rb-findings__summary" role="status">
        {message && <span className="rb-findings__message">{message}</span>}
        {`Showing ${shown.length} of ${findings.length} ${findings.length === 1 ? 'finding' : 'findings'}.`}
        {hidden > 0 && ` ${hidden} marked false positive ${hidden === 1 ? 'is' : 'are'} hidden.`}
      </p>
      {shown.length === 0 ? (
        <p className="rb-findings__empty">
          {'No findings match. '}
          <button type="button" className="rb-button" onClick={() => applyFilters(NO_FILTERS)}>Clear filters</button>
        </p>
      ) : (
        <div className="rb-findings__scroll" role="region" aria-label="Findings table" tabIndex={0}>
          <table className="rb-findings__table">
            <thead>
              <tr>{['Severity', 'Finding', 'Status', 'Engagement', 'Affected', 'CVSS'].map((h) => <th key={h} scope="col">{h}</th>)}</tr>
            </thead>
            <tbody>
              {shown.map((f) => {
                const affected = fieldValue(f.data.affected)
                return (
                  <tr key={f.note.id}>
                    <td className={`rb-findings__severity is-${severityOf(f)}`}>{LABELS[severityOf(f)]}</td>
                    <td className="rb-findings__name">
                      <button type="button" className="rb-findings__open" title={f.note.path} onClick={() => onOpenNote(f.note.id)}>{f.title}</button>
                      {f.error && <span className="rb-findings__problem">Its fields could not be read</span>}
                    </td>
                    <td className="rb-findings__status">
                      {f.error ? STATUS_LABELS[f.status] : (
                        <select
                          aria-label={`Status of ${f.title}`}
                          value={saving[f.note.id] ?? f.status}
                          onChange={(event) => changeStatus(f, event.target.value)}
                        >
                          {Object.entries(STATUS_LABELS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
                        </select>
                      )}
                    </td>
                    <td>{f.engagement?.folder ?? 'No engagement'}</td>
                    <td><span className="rb-findings__affected" title={affected || undefined}>{affected}</span></td>
                    <td>
                      {f.cvss.text}
                      {!f.cvss.valid && <span className="rb-findings__problem">Not a valid score</span>}
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      )}
    </section>
  )
}
