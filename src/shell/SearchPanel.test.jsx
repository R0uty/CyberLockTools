/* @vitest-environment jsdom */
import React, { useState } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import SearchPanel from './SearchPanel.jsx'

const note = (id, path, body) => ({ id, path, body })

function Harness({ notes, loading = false, initial = '', ...handlers }) {
  const [query, setQuery] = useState(initial)
  const [matchCase, setMatchCase] = useState(false)
  return (
    <SearchPanel
      notes={notes}
      loading={loading}
      query={query}
      matchCase={matchCase}
      onQueryChange={setQuery}
      onMatchCaseChange={setMatchCase}
      onOpenHit={handlers.onOpenHit ?? (() => {})}
      onOpenNote={handlers.onOpenNote ?? (() => {})}
      onClose={handlers.onClose ?? (() => {})}
    />
  )
}

const field = () => screen.getByRole('textbox', { name: 'Search notes' })
const type = (text) => {
  fireEvent.change(field(), { target: { value: text } })
  act(() => { vi.advanceTimersByTime(200) })
}

const notes = [
  note('a', 'Findings/F-03.md', 'one\nthe Admin\'-- login\nAdmin again admin'),
  note('b', 'Welcome.md', 'nothing here\nadmin panel'),
]

describe('SearchPanel', () => {
  beforeEach(() => vi.useFakeTimers())
  afterEach(() => {
    cleanup()
    vi.useRealTimers()
  })

  it('shows results after the debounce, with a summary and marks', () => {
    render(<Harness notes={notes} />)
    fireEvent.change(field(), { target: { value: 'admin' } })
    expect(screen.queryByText(/matches in/)).toBeNull()
    act(() => { vi.advanceTimersByTime(200) })
    expect(screen.getByRole('status').textContent).toBe('4 matches in 2 notes')
    const marks = document.querySelectorAll('mark')
    expect(marks).toHaveLength(4)
    expect(marks[0].textContent).toBe('match: Admin')
  })

  it('uses the singular summary', () => {
    render(<Harness notes={notes} />)
    type('nothing')
    expect(screen.getByRole('status').textContent).toBe('1 match in 1 note')
  })

  it('says so when nothing matches, and shows nothing for an empty query', () => {
    render(<Harness notes={notes} />)
    expect(screen.getByRole('status').textContent).toBe('')
    type('zzz')
    expect(screen.getByRole('status').textContent).toBe('No matches')
  })

  it('clears results at once when the field is emptied', () => {
    render(<Harness notes={notes} />)
    type('admin')
    fireEvent.change(field(), { target: { value: '' } })
    expect(document.querySelectorAll('[data-nav]')).toHaveLength(0)
    expect(screen.getByRole('status').textContent).toBe('')
  })

  it('ArrowDown from Match case and Close search goes to the first row; groups are labelled', () => {
    render(<Harness notes={notes} />)
    type('admin')
    const first = document.querySelector('[data-nav]')
    for (const el of [screen.getByRole('checkbox', { name: 'Match case' }), screen.getByRole('button', { name: 'Close search' })]) {
      el.focus()
      fireEvent.keyDown(el, { key: 'ArrowDown' })
      expect(document.activeElement).toBe(first)
    }
    expect(screen.getByRole('group', { name: 'F-03' })).toBeTruthy()
  })

  it('Match case narrows the results', () => {
    render(<Harness notes={notes} />)
    type('Admin')
    expect(screen.getByRole('status').textContent).toBe('4 matches in 2 notes')
    fireEvent.click(screen.getByRole('checkbox', { name: 'Match case' }))
    expect(screen.getByRole('status').textContent).toBe('2 matches in 1 note')
  })

  it('moves between rows with ArrowDown and ArrowUp', () => {
    render(<Harness notes={notes} />)
    type('admin')
    const rows = Array.from(document.querySelectorAll('[data-nav]'))
    expect(rows).toHaveLength(5)
    field().focus()
    fireEvent.keyDown(field(), { key: 'ArrowDown' })
    expect(document.activeElement).toBe(rows[0])
    fireEvent.keyDown(rows[0], { key: 'ArrowDown' })
    expect(document.activeElement).toBe(rows[1])
    fireEvent.keyDown(rows[1], { key: 'ArrowUp' })
    fireEvent.keyDown(rows[0], { key: 'ArrowUp' })
    expect(document.activeElement).toBe(field())
  })

  it('Enter on a row opens that hit; on a note header opens the note', () => {
    const onOpenHit = vi.fn()
    const onOpenNote = vi.fn()
    render(<Harness notes={notes} onOpenHit={onOpenHit} onOpenNote={onOpenNote} />)
    type('login')
    const [header, row] = Array.from(document.querySelectorAll('[data-nav]'))
    fireEvent.keyDown(row, { key: 'Enter' })
    expect(onOpenHit).toHaveBeenCalledTimes(1)
    expect(onOpenHit.mock.calls[0][0]).toBe('a')
    expect(onOpenHit.mock.calls[0][1]).toMatchObject({ line: 2, text: 'login' })
    fireEvent.keyDown(header, { key: 'Enter' })
    expect(onOpenNote).toHaveBeenCalledWith('a')
  })

  it('Escape closes and does not propagate', () => {
    const onClose = vi.fn()
    const seen = vi.fn()
    window.addEventListener('keydown', seen)
    render(<Harness notes={notes} onClose={onClose} />)
    fireEvent.keyDown(field(), { key: 'Escape' })
    window.removeEventListener('keydown', seen)
    expect(onClose).toHaveBeenCalledTimes(1)
    expect(seen).not.toHaveBeenCalled()
  })

  it('shows Loading notes… and no results while loading', () => {
    render(<Harness notes={notes} loading initial="admin" />)
    act(() => { vi.advanceTimersByTime(200) })
    expect(screen.getByRole('status').textContent).toBe('Loading notes…')
    expect(document.querySelectorAll('[data-nav]')).toHaveLength(0)
  })

  it('labels tool block hits and lists path-only notes', () => {
    const body = '```tool:jwt-debugger\ninput:\n  token: needle\n```\n'
    render(<Harness notes={[note('t', 'T.md', body), note('p', 'needle path.md', 'x')]} />)
    type('needle')
    expect(screen.getByText('Tool block')).toBeTruthy()
    expect(screen.getByText('Path matches')).toBeTruthy()
  })

  it('shows the per-note overflow and the total cap copy', () => {
    const big = Array.from({ length: 30 }, () => 'hit').join('\n')
    const many = Array.from({ length: 12 }, (_, i) => note(String(i), `n${String(i).padStart(2, '0')}.md`, big))
    render(<Harness notes={many} />)
    type('hit')
    expect(screen.getAllByText('and 10 more in this note').length).toBeGreaterThan(0)
    expect(screen.getByText('Showing the first 200 matches')).toBeTruthy()
    expect(screen.getByRole('status').textContent).toBe('360 matches in 12 notes')
  })

  it('shows each note\'s match count in its heading row', () => {
    render(<Harness notes={notes} />)
    type('admin')
    expect(screen.getByText('3 matches')).toBeTruthy()
    expect(screen.getByText('1 match')).toBeTruthy()
  })

  it('focuses and selects the field again when focusNonce changes', () => {
    const props = {
      notes, loading: false, query: 'abc', matchCase: false, onQueryChange() {}, onMatchCaseChange() {},
      onOpenHit() {}, onOpenNote() {}, onClose() {},
    }
    const { rerender } = render(<SearchPanel {...props} focusNonce={1} />)
    screen.getByRole('button', { name: 'Close search' }).focus()
    rerender(<SearchPanel {...props} focusNonce={1} />)
    expect(document.activeElement).not.toBe(field())
    rerender(<SearchPanel {...props} focusNonce={2} />)
    expect(document.activeElement).toBe(field())
    expect(field().selectionStart).toBe(0)
    expect(field().selectionEnd).toBe(3)
  })

  it('focuses the field on open and has a Close search button', () => {
    const onClose = vi.fn()
    render(<Harness notes={notes} onClose={onClose} />)
    expect(document.activeElement).toBe(field())
    fireEvent.click(screen.getByRole('button', { name: 'Close search' }))
    expect(onClose).toHaveBeenCalled()
  })
})
