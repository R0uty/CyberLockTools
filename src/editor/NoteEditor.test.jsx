/* @vitest-environment jsdom */
import React from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { undo } from '@codemirror/commands'
import { completionStatus, startCompletion } from '@codemirror/autocomplete'
import NoteEditor from './NoteEditor.jsx'
import { getEditorText, getEditorView, setEditorText } from './editorTestUtils.js'

afterEach(cleanup)

describe('NoteEditor', () => {
  it('offers completion after [[ but not for ordinary typing', async () => {
    const notes = [{ id: '1', path: 'Recon.md', name: 'Recon.md' }]
    render(<NoteEditor value="" onChange={() => {}} label="Note text" linkNotes={notes} />)
    const view = getEditorView('Note text')
    setEditorText('Note text', 'plain Re')
    act(() => { view.dispatch({ selection: { anchor: 8 } }) })
    act(() => { startCompletion(view) })
    await new Promise((r) => setTimeout(r, 50))
    expect(completionStatus(view.state)).not.toBe('active')
    setEditorText('Note text', '[[Re')
    act(() => { view.dispatch({ selection: { anchor: 4 } }) })
    act(() => { startCompletion(view) })
    await waitFor(() => expect(completionStatus(view.state)).toBe('active'))
  })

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

  it('outside value swap is not undoable', () => {
    const { rerender } = render(<NoteEditor value="old" onChange={() => {}} label="Note text" />)
    rerender(<NoteEditor value="new" onChange={() => {}} label="Note text" />)
    act(() => { undo(getEditorView('Note text')) })
    expect(getEditorText('Note text')).toBe('new')
  })

  it('a stale echo of its own text does not overwrite newer typing', () => {
    const onChange = vi.fn()
    const { rerender } = render(<NoteEditor value="" onChange={onChange} label="Note text" />)
    setEditorText('Note text', 'a')
    setEditorText('Note text', 'ab')
    rerender(<NoteEditor value="a" onChange={onChange} label="Note text" />)
    expect(getEditorText('Note text')).toBe('ab')
    rerender(<NoteEditor value="ab" onChange={onChange} label="Note text" />)
    expect(getEditorText('Note text')).toBe('ab')
  })

  it('stale echoes of repeated text never undo newer typing', () => {
    const onChange = vi.fn()
    const { rerender } = render(<NoteEditor value="" onChange={onChange} label="Note text" />)
    setEditorText('Note text', 'a')
    setEditorText('Note text', 'ab')
    setEditorText('Note text', 'a')
    for (const echo of ['a', 'ab', 'a']) {
      rerender(<NoteEditor value={echo} onChange={onChange} label="Note text" />)
      expect(getEditorText('Note text')).toBe('a')
    }
  })

  it('an outside value equal to earlier typed text still replaces the doc', () => {
    const onChange = vi.fn()
    const { rerender } = render(<NoteEditor value="" onChange={onChange} label="Note text" />)
    setEditorText('Note text', 'a')
    rerender(<NoteEditor value="a" onChange={onChange} label="Note text" />)
    rerender(<NoteEditor value="b" onChange={onChange} label="Note text" />)
    expect(getEditorText('Note text')).toBe('b')
    rerender(<NoteEditor value="a" onChange={onChange} label="Note text" />)
    expect(getEditorText('Note text')).toBe('a')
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

  it.each([
    ['at the very start, where a note opens', 0, 0],
    ['inside the properties', 8, 8],
    ['with a selection that starts in the properties', 2, 27],
  ])('insertText never lands above or in the properties: cursor %s', (_, from, to) => {
    const apiRef = { current: null }
    const top = '---\ntype: finding\n---\n'
    render(<NoteEditor value={`${top}Body text`} onChange={() => {}} apiRef={apiRef} label="Note text" />)
    act(() => {
      apiRef.current.selectRange(from, to)
      apiRef.current.insertText('BLOCK')
    })
    expect(getEditorText('Note text')).toBe(to > top.length ? `${top}BLOCK\ntext` : `${top}BLOCK\nBody text`)
  })

  it('insertText goes to the start of a note that has no properties', () => {
    const apiRef = { current: null }
    render(<NoteEditor value={'---\nafter a rule'} onChange={() => {}} apiRef={apiRef} label="Note text" />)
    act(() => apiRef.current.insertText('BLOCK'))
    expect(getEditorText('Note text')).toBe('BLOCK\n---\nafter a rule')
  })

  it('insertText leaves the cursor after the block when text follows', () => {
    const apiRef = { current: null }
    render(<NoteEditor value={'Some text\nmore'} onChange={() => {}} apiRef={apiRef} label="Note text" />)
    const view = getEditorView('Note text')
    act(() => view.dispatch({ selection: { anchor: 9 } }))
    act(() => apiRef.current.insertText('```tool:jwt\n```'))
    expect(getEditorText('Note text')).toBe('Some text\n```tool:jwt\n```\nmore')
    expect(view.state.selection.main.head).toBe(view.state.doc.toString().indexOf('more'))
    expect(view.contentDOM.querySelector('.rb-block')).not.toBeNull()
  })

  it('insertText before a blank line leaves the cursor on the line after the fence', () => {
    const apiRef = { current: null }
    render(<NoteEditor value={'a\n\nb'} onChange={() => {}} apiRef={apiRef} label="Note text" />)
    const view = getEditorView('Note text')
    act(() => view.dispatch({ selection: { anchor: 2 } }))
    act(() => apiRef.current.insertText('```tool:jwt\n```'))
    expect(getEditorText('Note text')).toBe('a\n```tool:jwt\n```\nb')
    expect(view.state.selection.main.head).toBe(view.state.doc.line(4).from)
    expect(view.contentDOM.querySelector('.rb-block')).not.toBeNull()
  })

  it('selectRange selects and clamps, selectedText reads one-line selections', () => {
    const apiRef = { current: null }
    render(<NoteEditor value={'one two\nthree'} onChange={() => {}} apiRef={apiRef} label="Note text" />)
    const view = getEditorView('Note text')
    act(() => apiRef.current.selectRange(4, 7))
    expect(view.state.selection.main).toMatchObject({ from: 4, to: 7 })
    expect(apiRef.current.selectedText()).toBe('two')
    act(() => apiRef.current.selectRange(0, 999))
    expect(view.state.selection.main).toMatchObject({ from: 0, to: 13 })
    expect(apiRef.current.selectedText()).toBe('')
  })

  it('selectRange can scroll a different position into view than the caret', () => {
    const apiRef = { current: null }
    render(<NoteEditor value={'one two\nthree'} onChange={() => {}} apiRef={apiRef} label="Note text" />)
    const view = getEditorView('Note text')
    const spy = vi.spyOn(view, 'dispatch')
    act(() => apiRef.current.selectRange(3, 3, { scrollTo: 8 }))
    const spec = spy.mock.calls[0][0]
    expect(spec.scrollIntoView).toBeFalsy()
    const effects = [].concat(spec.effects)
    expect(effects).toHaveLength(1)
    expect(effects[0].value.range.from).toBe(8)
    expect(view.state.selection.main.head).toBe(3)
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
    act(() => { view.dispatch({ selection: { anchor: 5 } }) })
    const monoSpan = (text) => [...view.dom.querySelectorAll('.cm-line span')]
      .find((el) => el.textContent.includes(text) && /var\(--font-mono\)|IBM Plex Mono/.test(getComputedStyle(el).fontFamily))
    expect(monoSpan('alg: HS256')).toBeTruthy()
    expect(monoSpan('inline')).toBeTruthy()
  })

  it('opens a [[link]] on mousedown', () => {
    const onOpenLink = vi.fn()
    render(<NoteEditor value={'start\n\nsee [[Recon]]'} onChange={() => {}} onOpenLink={onOpenLink} label="Note text" />)
    const link = document.querySelector('.rb-md-wikilink')
    fireEvent.mouseDown(link, { button: 0, shiftKey: true })
    fireEvent.mouseDown(document.querySelector('.cm-editor'), { button: 0 })
    expect(onOpenLink).not.toHaveBeenCalled()
    const before = getEditorView('Note text').state.selection.main.head
    fireEvent.mouseDown(link, { button: 0 })
    expect(onOpenLink).toHaveBeenCalledTimes(1)
    expect(onOpenLink).toHaveBeenCalledWith('Recon')
    expect(getEditorView('Note text').state.selection.main.head).toBe(before)
  })

  it('a click on a link in the line being edited places the cursor instead of opening it', () => {
    const onOpenLink = vi.fn()
    render(<NoteEditor value={'see [[Recon]]\n\nsee [[Loot]]'} onChange={() => {}} onOpenLink={onOpenLink} label="Note text" />)
    const view = getEditorView('Note text')
    act(() => { view.focus() })
    const [recon, loot] = document.querySelectorAll('.rb-md-wikilink')
    fireEvent.mouseDown(recon, { button: 0 })
    expect(onOpenLink).not.toHaveBeenCalled()
    fireEvent.mouseDown(recon, { button: 0, ctrlKey: true })
    expect(onOpenLink).toHaveBeenLastCalledWith('Recon')
    fireEvent.mouseDown(loot, { button: 0 })
    expect(onOpenLink).toHaveBeenLastCalledWith('Loot')
  })

  it('inserts below a code block the cursor is in, not into it', () => {
    const apiRef = { current: null }
    render(<NoteEditor value={'```sh\nid\nls\n```\nend'} onChange={() => {}} apiRef={apiRef} label="Note text" />)
    act(() => { getEditorView('Note text').dispatch({ selection: { anchor: 8 } }) })
    act(() => apiRef.current.insertText('```tool:jwt\n```'))
    expect(getEditorText('Note text')).toBe('```sh\nid\nls\n```\n```tool:jwt\n```\nend')
  })

  it('never removes code that was not selected', () => {
    const doc = 'above\n```sh\nid\nls\n```\nend'
    for (const [anchor, head] of [[2, 14], [14, 2], [14, doc.length]]) {
      const apiRef = { current: null }
      render(<NoteEditor value={doc} onChange={() => {}} apiRef={apiRef} label="Note text" />)
      act(() => { getEditorView('Note text').dispatch({ selection: { anchor, head } }) })
      act(() => apiRef.current.insertText('NEW'))
      expect(getEditorText('Note text')).toBe('above\n```sh\nid\nls\n```\nNEW\nend')
      cleanup()
    }
  })

  it('toggles a task checkbox on click without moving the selection', () => {
    const onChange = vi.fn()
    render(<NoteEditor value={'- [ ] a\n\nend'} onChange={onChange} label="Note text" />)
    const box = document.querySelector('input.rb-task')
    expect(box).toBeTruthy()
    const before = getEditorView('Note text').state.selection.main.head
    fireEvent.mouseDown(box, { button: 0 })
    fireEvent.click(box, { button: 0 })
    expect(onChange).toHaveBeenCalledTimes(1)
    expect(onChange).toHaveBeenLastCalledWith('- [x] a\n\nend')
    expect(getEditorView('Note text').state.selection.main.head).toBe(before)
  })

  describe('onCursorLine', () => {
    it('reports the cursor line once at mount, then on line or text changes only', () => {
      const onCursorLine = vi.fn()
      render(<NoteEditor value={'abc\n- [ ] Decode'} onChange={() => {}} label="Note text" onCursorLine={onCursorLine} />)
      expect(onCursorLine).toHaveBeenCalledTimes(1)
      expect(onCursorLine).toHaveBeenLastCalledWith(1, 'abc')
      const view = getEditorView('Note text')
      act(() => { view.dispatch({ changes: { from: 3, insert: 'd' } }) })
      expect(onCursorLine).toHaveBeenCalledTimes(2)
      expect(onCursorLine).toHaveBeenLastCalledWith(1, 'abcd')
      // An edit on another line does not change the cursor line.
      act(() => { view.dispatch({ changes: { from: view.state.doc.length, insert: '!' }, selection: { anchor: 1 } }) })
      expect(onCursorLine).toHaveBeenCalledTimes(2)
    })

    it('reports a move to another line, and not a repeated selection', () => {
      const onCursorLine = vi.fn()
      render(<NoteEditor value={'abc\n- [ ] Decode'} onChange={() => {}} label="Note text" onCursorLine={onCursorLine} />)
      const view = getEditorView('Note text')
      act(() => { view.dispatch({ selection: { anchor: 6 } }) })
      expect(onCursorLine).toHaveBeenCalledTimes(2)
      expect(onCursorLine).toHaveBeenLastCalledWith(2, '- [ ] Decode')
      act(() => { view.dispatch({ selection: { anchor: 6 } }) })
      act(() => { view.dispatch({ selection: { anchor: 8 } }) })
      expect(onCursorLine).toHaveBeenCalledTimes(2)
    })
  })
})
