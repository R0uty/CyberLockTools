import React, { useEffect, useId, useMemo, useRef, useState } from 'react'
import { MAX_LINES, normalizeQuery, searchNotes } from '../search/searchNotes.js'
import '../styles/shell/shell.css'
import '../styles/shell/search.css'

const DEBOUNCE_MS = 150

const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`

// The snippet cut at the mark ranges, each marked part in a <mark>.
function Snippet({ snippet, marks }) {
  const parts = []
  let at = 0
  marks.forEach(([from, to], i) => {
    if (from > at) parts.push(snippet.slice(at, from))
    parts.push(<mark key={i}><span className="rb-visually-hidden">match: </span>{snippet.slice(from, to)}</mark>)
    at = to
  })
  if (at < snippet.length) parts.push(snippet.slice(at))
  return <span className="rb-search__snippet">{parts}</span>
}

export default function SearchPanel({
  notes, loading, query, matchCase, focusNonce = 0, onQueryChange, onMatchCaseChange, onOpenHit, onOpenNote, onClose,
}) {
  const inputId = useId()
  const rootRef = useRef(null)
  const inputRef = useRef(null)
  const [debounced, setDebounced] = useState(query)

  useEffect(() => {
    inputRef.current?.focus()
    inputRef.current?.select()
  }, [focusNonce])

  useEffect(() => {
    const timer = setTimeout(() => setDebounced(query), DEBOUNCE_MS)
    return () => clearTimeout(timer)
  }, [query])

  // An emptied field clears the results at once; typing waits for the debounce.
  const live = normalizeQuery(query) === '' ? query : debounced
  const results = useMemo(
    () => (loading ? null : searchNotes(notes, live, { matchCase })),
    [loading, notes, live, matchCase],
  )

  const navItems = () => Array.from(rootRef.current?.querySelectorAll('[data-nav]') ?? [])

  const onKeyDown = (event) => {
    if (event.key === 'Escape') {
      event.preventDefault()
      event.stopPropagation()
      onClose()
      return
    }
    if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return
    const items = navItems()
    const at = items.indexOf(document.activeElement)
    if (event.key === 'ArrowDown') {
      if (items[at + 1]) {
        event.preventDefault()
        items[at + 1].focus()
      }
    } else if (at === 0) {
      event.preventDefault()
      inputRef.current?.focus()
    } else if (at > 0) {
      event.preventDefault()
      items[at - 1].focus()
    }
  }

  const onRowKeyDown = (event, open) => {
    if (event.key !== 'Enter') return
    event.preventDefault()
    open()
  }

  const hasQuery = normalizeQuery(live) !== ''
  let status = ''
  if (loading) status = 'Loading notes…'
  else if (results && hasQuery) {
    status = results.totalMatches === 0
      ? 'No matches'
      : `${plural(results.totalMatches, 'match', 'matches')} in ${plural(results.totalNotes, 'note', 'notes')}`
  }

  return (
    <section className="rb-search" ref={rootRef} aria-label="Search" onKeyDown={onKeyDown}>
      <div className="rb-search__head">
        <label className="rb-search__label" htmlFor={inputId}>Search notes</label>
        <button type="button" className="rb-button rb-search__close" onClick={onClose}>Close search</button>
      </div>
      <input
        id={inputId}
        ref={inputRef}
        className="rb-search__input"
        type="text"
        autoComplete="off"
        spellCheck={false}
        value={query}
        onChange={(event) => onQueryChange(event.target.value)}
      />
      <label className="rb-search__case">
        <input type="checkbox" checked={matchCase} onChange={(event) => onMatchCaseChange(event.target.checked)} />
        Match case
      </label>
      <p className="rb-search__status" role="status">{status}</p>
      {results && hasQuery && (
        <div className="rb-search__results">
          {results.groups.map((group) => (
            <div className="rb-search__group" key={group.noteId} role="group" aria-label={group.title}>
              <button
                type="button"
                className="rb-search__note"
                data-nav
                onClick={() => onOpenNote(group.noteId)}
                onKeyDown={(event) => onRowKeyDown(event, () => onOpenNote(group.noteId))}
              >
                <span className="rb-search__title">{group.title}</span>
                {group.folder && <span className="rb-search__folder">{group.folder}</span>}
                {group.pathMatch && <span className="rb-search__folder">Path matches</span>}
                <span className="rb-search__count">
                  <span aria-hidden="true">{group.matchCount}</span>
                  <span className="rb-visually-hidden">{plural(group.matchCount, 'match', 'matches')}</span>
                </span>
              </button>
              {group.hits.map((hit, i) => (
                <button
                  type="button"
                  key={i}
                  className="rb-search__hit"
                  data-nav
                  onClick={() => onOpenHit(group.noteId, hit)}
                  onKeyDown={(event) => onRowKeyDown(event, () => onOpenHit(group.noteId, hit))}
                >
                  <span className="rb-search__line">{hit.block ? 'Tool block' : hit.line}</span>
                  <Snippet snippet={hit.snippet} marks={hit.marks} />
                </button>
              ))}
              {group.hiddenLines > 0 && (
                <p className="rb-search__more">and {group.hiddenLines} more in this note</p>
              )}
            </div>
          ))}
          {results.truncated && <p className="rb-search__more">Showing the first {MAX_LINES} matches</p>}
        </div>
      )}
    </section>
  )
}
