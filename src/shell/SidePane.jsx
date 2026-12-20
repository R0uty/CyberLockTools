import React, { Suspense, useMemo } from 'react'
import { buildBacklinks, closesFence, openFence } from '../vault/links.js'
import { parseFrontmatter, titleFromPath } from '../vault/note.js'
import '../styles/shell/shell.css'

// Lazy, so the flow definitions stay out of the startup bundle.
const FlowGuidance = React.lazy(() => import('./FlowGuidance.jsx'))

const HIDDEN_PROPERTIES = new Set(['snapshot'])
const HEADING = /^(#{1,2})\s+(.+?)\s*#*\s*$/

function formatValue(value) {
  return typeof value === 'string' ? value : JSON.stringify(value)
}

function outlineOf(content) {
  const headings = []
  let fence = null
  for (const line of String(content ?? '').split(/\r?\n/)) {
    if (fence) {
      if (closesFence(line, fence)) fence = null
      continue
    }
    fence = openFence(line)
    if (fence) continue
    const match = HEADING.exec(line)
    if (match) headings.push({ level: match[1].length, text: match[2] })
  }
  return headings
}

export default function SidePane({ note, notes = [], onOpenNote, cursor = null, onGoToLine }) {
  const backlinks = useMemo(() => buildBacklinks(notes), [notes])
  const entries = note ? (backlinks.get(note.id) ?? []) : []
  const titles = useMemo(() => new Map(notes.map((n) => [n.id, titleFromPath(n.path)])), [notes])

  const { properties, error, outline, flowKey } = useMemo(() => {
    const parsed = parseFrontmatter(note?.body)
    return {
      properties: Object.entries(parsed.data).filter(([key]) => !HIDDEN_PROPERTIES.has(key)),
      error: parsed.error,
      outline: outlineOf(parsed.content),
      flowKey: typeof parsed.data.flow === 'string' && parsed.data.flow ? parsed.data.flow : null,
    }
  }, [note?.body])

  return (
    <aside className="rb-side" aria-label="Note details">
      {flowKey && note && (
        <Suspense fallback={null}>
          <FlowGuidance
            flowKey={flowKey}
            body={note.body}
            cursor={cursor}
            onGoTo={(target) => onGoToLine?.(note.id, target)}
          />
        </Suspense>
      )}
      <section className="rb-side__section">
        <h2 className="rb-side__heading">Properties</h2>
        {error ? (
          <p className="rb-side__error">Properties could not be read: the YAML is invalid</p>
        ) : properties.length === 0 ? (
          <p className="rb-side__empty">No properties</p>
        ) : (
          <dl className="rb-side__props">
            {properties.map(([key, value]) => (
              <div key={key} className="rb-side__prop">
                <dt>{key}</dt>
                <dd>{formatValue(value)}</dd>
              </div>
            ))}
          </dl>
        )}
      </section>
      <section className="rb-side__section">
        <h2 className="rb-side__heading">Outline</h2>
        {outline.length === 0 ? (
          <p className="rb-side__empty">No headings</p>
        ) : (
          <ul className="rb-side__outline">
            {outline.map((heading, index) => (
              <li key={index} className={`rb-side__item rb-side__item--h${heading.level}`}>
                {heading.text}
              </li>
            ))}
          </ul>
        )}
      </section>
      <section className="rb-side__section">
        <h2 className="rb-side__heading">Backlinks</h2>
        {entries.length === 0 ? (
          <p className="rb-side__empty">No backlinks</p>
        ) : (
          <ul className="rb-side__backlinks">
            {entries.map((entry, index) => (
              <li key={index}>
                <button type="button" className="rb-side__backlink" onClick={() => onOpenNote?.(entry.sourceId)}>
                  <strong>{titles.get(entry.sourceId)}</strong>
                  <span className="rb-side__line">{entry.line}</span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>
    </aside>
  )
}
