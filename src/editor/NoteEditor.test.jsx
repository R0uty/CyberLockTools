/* @vitest-environment jsdom */
import React from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, render, screen } from '@testing-library/react'
import { undo } from '@codemirror/commands'
import NoteEditor from './NoteEditor.jsx'
import { getEditorText, getEditorView, setEditorText } from './editorTestUtils.js'

afterEach(cleanup)

describe('NoteEditor', () => {
  it('renders with an accessible name', () => {
    render(<NoteEditor value="" onChange={() => {}} label="Note text" />)
    const el = screen.getByLabelText('Note text')
    expect(el.getAttribute('contenteditable')).toBe('true')
    expect(el.getAttribute('aria-multiline')).toBe('true')
  })

  it('reports edits', () => {
    const onChange = vi.fn()
    render(<NoteEditor value="" onChange={onChange} label="Note text" />)
    setEditorText('Note text', 'abc')
    expect(onChange).toHaveBeenCalledTimes(1)
    expect(onChange).toHaveBeenCalledWith('abc')
  })

  it('outside value replaces the doc silently', () => {
    const onChange = vi.fn()
    const { rerender } = render(<NoteEditor value="old" onChange={onChange} label="Note text" />)
    rerender(<NoteEditor value="new" onChange={onChange} label="Note text" />)
    expect(getEditorText('Note text')).toBe('new')
    expect(onChange).not.toHaveBeenCalled()
  })

  it('insertText puts a block on its own line', () => {
    const apiRef = { current: null }
    render(<NoteEditor value="a" onChange={() => {}} apiRef={apiRef} label="Note text" />)
    const view = getEditorView('Note text')
    act(() => view.dispatch({ selection: { anchor: 1 } }))
    act(() => apiRef.current.insertText('```tool:jwt\n```'))
    expect(getEditorText('Note text')).toBe('a\n```tool:jwt\n```\n')
    expect(view.state.selection.main.head).toBe(view.state.doc.length)
  })

  it('clears apiRef on unmount', () => {
    const apiRef = { current: null }
    const { unmount } = render(<NoteEditor value="" onChange={() => {}} apiRef={apiRef} label="Note text" />)
    expect(typeof apiRef.current.focus).toBe('function')
    unmount()
    expect(apiRef.current).toBeNull()
  })

  it('undo works', () => {
    render(<NoteEditor value="start" onChange={() => {}} label="Note text" />)
    setEditorText('Note text', 'changed')
    act(() => { undo(getEditorView('Note text')) })
    expect(getEditorText('Note text')).toBe('start')
  })

  it('styles fenced and inline code in the mono font', () => {
    render(<NoteEditor value={'```tool:jwt\nalg: HS256\n```\n\nuse `inline` here'} onChange={() => {}} label="Note text" />)
    const view = getEditorView('Note text')
    const monoSpan = (text) => [...view.dom.querySelectorAll('.cm-line span')]
      .find((el) => el.textContent.includes(text) && getComputedStyle(el).fontFamily.includes('IBM Plex Mono'))
    expect(monoSpan('alg: HS256')).toBeTruthy()
    expect(monoSpan('inline')).toBeTruthy()
  })
})
