/* @vitest-environment jsdom */
import React from 'react'
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import NotePane from './NotePane.jsx'
import SidePane from './SidePane.jsx'
import { getEditorText, getEditorView, setEditorText } from '../editor/editorTestUtils.js'

// jsdom has no layout. Revealing a search hit scrolls the editor, and CodeMirror then
// measures text ranges in an animation frame that can land after a test ends.
const rangeRects = {
  getClientRects: Range.prototype.getClientRects,
  getBoundingClientRect: Range.prototype.getBoundingClientRect,
}

beforeAll(() => {
  Range.prototype.getClientRects = () => []
  Range.prototype.getBoundingClientRect = () => ({ top: 0, left: 0, right: 0, bottom: 0, width: 0, height: 0, x: 0, y: 0 })
})

afterAll(() => {
  Range.prototype.getClientRects = rangeRects.getClientRects
  Range.prototype.getBoundingClientRect = rangeRects.getBoundingClientRect
})

afterEach(() => {
  cleanup()
  vi.useRealTimers()
})

function deferred() {
  let resolve
  let reject
  const promise = new Promise((res, rej) => { resolve = res; reject = rej })
  return { promise, resolve, reject }
}

const base = { id: 'n1', vaultId: 'v', path: 'Findings/F-03.md', body: '---\nseverity: High\n---\n# F-03\n', createdAt: '', updatedAt: '' }

describe('NotePane', () => {
  it('autosaves edits after the debounce', async () => {
    const onSave = vi.fn(async n => n)
    render(<NotePane note={base} onSave={onSave} onRename={vi.fn()} onDelete={vi.fn()} autosaveMs={400} />)
    await screen.findByLabelText('Note text')
    vi.useFakeTimers()
    setEditorText('Note text', 'changed')
    expect(onSave).not.toHaveBeenCalled()
    await act(() => vi.advanceTimersByTimeAsync(400))
    expect(onSave).toHaveBeenCalledWith(expect.objectContaining({ body: 'changed' }))
    vi.useRealTimers()
  })

  it('flushes a pending autosave when the note changes or the pane unmounts', async () => {
    const onSave = vi.fn(async n => n)
    const { rerender, unmount } = render(<NotePane note={base} onSave={onSave} onRename={vi.fn()} onDelete={vi.fn()} autosaveMs={400} />)
    await screen.findByLabelText('Note text')
    setEditorText('Note text', 'one')
    rerender(<NotePane note={{ ...base, id: 'n2', path: 'b.md' }} onSave={onSave} onRename={vi.fn()} onDelete={vi.fn()} autosaveMs={400} />)
    expect(onSave).toHaveBeenCalledWith(expect.objectContaining({ id: 'n1', body: 'one' }))
    await screen.findByLabelText('Note text')
    setEditorText('Note text', 'two')
    unmount()
    expect(onSave).toHaveBeenLastCalledWith(expect.objectContaining({ id: 'n2', body: 'two' }))
  })

  it('flushes a pending autosave when the page is hidden', async () => {
    const onSave = vi.fn(async n => n)
    render(<NotePane note={base} onSave={onSave} onRename={vi.fn()} onDelete={vi.fn()} autosaveMs={400} />)
    await screen.findByLabelText('Note text')
    vi.useFakeTimers()
    setEditorText('Note text', 'typed just now')
    const visibility = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden')
    await act(async () => { document.dispatchEvent(new Event('visibilitychange')) })
    expect(onSave).toHaveBeenCalledTimes(1)
    expect(onSave).toHaveBeenCalledWith(expect.objectContaining({ body: 'typed just now' }))
    await act(() => vi.advanceTimersByTimeAsync(400))
    expect(onSave).toHaveBeenCalledTimes(1)
    visibility.mockRestore()
    vi.useRealTimers()
  })

  it('flushes a pending autosave on pagehide and stops listening after unmount', async () => {
    const onSave = vi.fn(async n => n)
    const { unmount } = render(<NotePane note={base} onSave={onSave} onRename={vi.fn()} onDelete={vi.fn()} autosaveMs={400} />)
    await screen.findByLabelText('Note text')
    setEditorText('Note text', 'last words')
    await act(async () => { window.dispatchEvent(new Event('pagehide')) })
    expect(onSave).toHaveBeenCalledWith(expect.objectContaining({ body: 'last words' }))
    const removeWindow = vi.spyOn(window, 'removeEventListener')
    const removeDocument = vi.spyOn(document, 'removeEventListener')
    unmount()
    expect(removeWindow).toHaveBeenCalledWith('pagehide', expect.any(Function))
    expect(removeDocument).toHaveBeenCalledWith('visibilitychange', expect.any(Function))
    removeWindow.mockRestore()
    removeDocument.mockRestore()
  })

  it('shows Loading preview… until the renderer loads', async () => {
    render(<NotePane note={base} onSave={vi.fn()} onRename={vi.fn()} onDelete={vi.fn()} />)
    fireEvent.click(screen.getByRole('button', { name: 'Preview' }))
    expect(screen.getByText('Loading preview…')).toBeTruthy()
    await waitFor(() => expect(screen.queryByText('Loading preview…')).toBeNull())
  })

  it('preview strips script vectors', async () => {
    const evil = { ...base, body: '<img src=x onerror="alert(1)">\n\n[x](javascript:alert(1))\n\n<script>alert(1)</script>' }
    const { container } = render(<NotePane note={evil} onSave={vi.fn()} onRename={vi.fn()} onDelete={vi.fn()} />)
    fireEvent.click(screen.getByRole('button', { name: 'Preview' }))
    await waitFor(() => expect(container.querySelector('.rb-note__preview')).not.toBeNull())
    expect(container.innerHTML).not.toMatch(/onerror|javascript:|<script/i)
  })

  it('blocks remote images and opens links safely in preview', async () => {
    const md = { ...base, body: '![x](https://evil.test/p.png)\n\n[l](https://example.test)\n\n![d](data:image/png;base64,AAAA)' }
    const { container } = render(<NotePane note={md} onSave={vi.fn()} onRename={vi.fn()} onDelete={vi.fn()} />)
    fireEvent.click(screen.getByRole('button', { name: 'Preview' }))
    await waitFor(() => expect(container.querySelector('.rb-note__preview')).not.toBeNull())
    expect(container.innerHTML).not.toContain('evil.test')
    expect(container.innerHTML).toContain('[remote image blocked]')
    expect(container.innerHTML).toContain('data:image/png')
    const link = container.querySelector('a')
    expect(link.getAttribute('target')).toBe('_blank')
    expect(link.getAttribute('rel')).toBe('noopener noreferrer')
  })

  it('clicking or pressing Enter on a preview link calls onOpenLink', async () => {
    const note = { ...base, body: 'go [[Recon]] now' }
    const onOpenLink = vi.fn()
    const { container } = render(<NotePane note={note} onSave={vi.fn()} onRename={vi.fn()} onDelete={vi.fn()} onOpenLink={onOpenLink} linkExists={() => true} />)
    fireEvent.click(screen.getByRole('button', { name: 'Preview' }))
    const link = await waitFor(() => {
      const a = container.querySelector('a.rb-wikilink')
      expect(a).not.toBeNull()
      return a
    })
    fireEvent.click(link)
    expect(onOpenLink).toHaveBeenCalledWith('Recon')
    fireEvent.keyDown(link, { key: 'Enter' })
    expect(onOpenLink).toHaveBeenCalledTimes(2)
    fireEvent.keyDown(link, { key: 'a' })
    expect(onOpenLink).toHaveBeenCalledTimes(2)
  })

  it('marks preview links without a note as missing', async () => {
    const note = { ...base, body: '[[Ghost]]' }
    const { container } = render(<NotePane note={note} onSave={vi.fn()} onRename={vi.fn()} onDelete={vi.fn()} linkExists={() => false} />)
    fireEvent.click(screen.getByRole('button', { name: 'Preview' }))
    await waitFor(() => expect(container.querySelector('a.rb-wikilink--missing')).not.toBeNull())
  })

  it('keeps a failed save pending and retries or reports it on note switch', async () => {
    const onSave = vi.fn(async () => { throw new Error('disk full') })
    const onUnsaved = vi.fn()
    const props = { onSave, onUnsaved, onRename: vi.fn(), onDelete: vi.fn(), autosaveMs: 400 }
    const { rerender } = render(<NotePane note={base} {...props} />)
    await screen.findByLabelText('Note text')
    vi.useFakeTimers()
    setEditorText('Note text', 'x')
    await act(() => vi.advanceTimersByTimeAsync(400))
    expect(screen.getByText('Not saved: disk full')).toBeTruthy()
    expect(onSave).toHaveBeenCalledTimes(1)
    await act(async () => { rerender(<NotePane note={{ ...base, id: 'n2', path: 'b.md' }} {...props} />) })
    expect(onSave).toHaveBeenCalledTimes(2)
    expect(onSave).toHaveBeenLastCalledWith(expect.objectContaining({ id: 'n1', body: 'x' }))
    expect(onUnsaved).toHaveBeenCalledWith(expect.objectContaining({ id: 'n1' }), 'x', expect.any(Error))
    expect(screen.getByText('Saved')).toBeTruthy()
    vi.useRealTimers()
  })

  it('failed save on switch keeps the text', async () => {
    const error = new Error('disk full')
    const onSave = vi.fn(async () => { throw error })
    const onUnsaved = vi.fn()
    const props = { onSave, onUnsaved, onRename: vi.fn(), onDelete: vi.fn(), autosaveMs: 400 }
    const { rerender } = render(<NotePane note={base} {...props} />)
    await screen.findByLabelText('Note text')
    setEditorText('Note text', 'lost?')
    await act(async () => { rerender(<NotePane note={{ ...base, id: 'n2', path: 'b.md', body: '' }} {...props} />) })
    expect(onUnsaved).toHaveBeenCalledTimes(1)
    expect(onUnsaved).toHaveBeenCalledWith(expect.objectContaining({ id: 'n1' }), 'lost?', error)
    expect(screen.getByText('Saved')).toBeTruthy()
  })

  it('draft is restored', async () => {
    const onSave = vi.fn(async n => n)
    render(<NotePane note={base} draft="kept" onSave={onSave} onRename={vi.fn()} onDelete={vi.fn()} autosaveMs={50} />)
    expect(screen.getByText('Unsaved changes restored')).toBeTruthy()
    expect(onSave).not.toHaveBeenCalled()
    await screen.findByLabelText('Note text')
    expect(getEditorText('Note text')).toBe('kept')
    await waitFor(() => expect(onSave).toHaveBeenCalledWith(expect.objectContaining({ id: 'n1', body: 'kept' })))
    await waitFor(() => expect(screen.getByText('Saved')).toBeTruthy())
  })

  it('rename waits for the save in flight', async () => {
    const save = deferred()
    const onSave = vi.fn(() => save.promise)
    const onRename = vi.fn(async (n, path) => ({ ...n, path }))
    render(<NotePane note={base} onSave={onSave} onRename={onRename} onDelete={vi.fn()} autosaveMs={400} />)
    await screen.findByLabelText('Note text')
    vi.useFakeTimers()
    setEditorText('Note text', 'v2')
    await act(() => vi.advanceTimersByTimeAsync(400))
    expect(onSave).toHaveBeenCalledWith(expect.objectContaining({ body: 'v2' }))
    const title = screen.getByLabelText('Note name')
    fireEvent.change(title, { target: { value: 'F-01' } })
    await act(async () => { fireEvent.blur(title) })
    expect(onRename).not.toHaveBeenCalled()
    await act(async () => { save.resolve({ ...base, body: 'v2' }) })
    expect(onRename).toHaveBeenCalledTimes(1)
    expect(onRename).toHaveBeenCalledWith(expect.objectContaining({ id: 'n1', body: 'v2' }), 'Findings/F-01.md')
    vi.useRealTimers()
  })

  it('switch during rename saves under the new path', async () => {
    const onSave = vi.fn(async n => n)
    const rename = deferred()
    const onRename = vi.fn(() => rename.promise)
    const props = { onSave, onRename, onDelete: vi.fn(), autosaveMs: 400 }
    const { rerender } = render(<NotePane note={base} {...props} />)
    await screen.findByLabelText('Note text')
    const title = screen.getByLabelText('Note name')
    fireEvent.change(title, { target: { value: 'F-01' } })
    fireEvent.blur(title)
    expect(onRename).toHaveBeenCalledWith(expect.objectContaining({ id: 'n1' }), 'Findings/F-01.md')
    setEditorText('Note text', 'more')
    rerender(<NotePane note={{ ...base, id: 'n2', path: 'b.md', body: '' }} {...props} />)
    expect(onSave).not.toHaveBeenCalled()
    await act(async () => { rename.resolve({ ...base, path: 'Findings/F-01.md' }) })
    expect(onSave).toHaveBeenCalledTimes(1)
    expect(onSave).toHaveBeenLastCalledWith(expect.objectContaining({ id: 'n1', path: 'Findings/F-01.md', body: 'more' }))
    expect(screen.getByLabelText('Note name').value).toBe('b')
    expect(screen.queryByRole('alert')).toBeNull()
  })

  it('old save never writes status into the new note', async () => {
    const save = deferred()
    const onSave = vi.fn(() => save.promise)
    const onUnsaved = vi.fn()
    const props = { onSave, onUnsaved, onRename: vi.fn(), onDelete: vi.fn(), autosaveMs: 400 }
    const { rerender } = render(<NotePane note={base} {...props} />)
    await screen.findByLabelText('Note text')
    vi.useFakeTimers()
    setEditorText('Note text', 'held')
    await act(() => vi.advanceTimersByTimeAsync(400))
    expect(onSave).toHaveBeenCalledTimes(1)
    const b = { ...base, id: 'n2', path: 'b.md', body: 'bee' }
    await act(async () => { rerender(<NotePane note={b} {...props} />) })
    expect(screen.getByText('Saved')).toBeTruthy()
    const error = new Error('disk full')
    await act(async () => { save.reject(error) })
    expect(screen.getByText('Saved')).toBeTruthy()
    expect(onUnsaved).toHaveBeenCalledWith(expect.objectContaining({ id: 'n1' }), 'held', error)
    await act(() => vi.advanceTimersByTimeAsync(2000))
    expect(onSave).toHaveBeenCalledTimes(1)
    vi.useRealTimers()
  })

  it('block edit is saved to its own note after a switch', async () => {
    const onSave = vi.fn(async n => n)
    const props = { onSave, onRename: vi.fn(), onDelete: vi.fn(), autosaveMs: 400 }
    const { rerender } = render(<NotePane note={base} {...props} />)
    await screen.findByLabelText('Note text')
    const block = '```tool:jwt\ninput: {}\noutput: x\n```'
    setEditorText('Note text', block)
    rerender(<NotePane note={{ ...base, id: 'n2', path: 'b.md', body: '' }} {...props} />)
    expect(onSave).toHaveBeenCalledTimes(1)
    expect(onSave).toHaveBeenCalledWith(expect.objectContaining({ id: 'n1', body: block }))
  })

  it('keeps unsaved text and does not stick on Saving… when delete fails', async () => {
    const onSave = vi.fn(async n => n)
    const onDelete = vi.fn(async () => { throw new Error('locked') })
    render(<NotePane note={base} onSave={onSave} onRename={vi.fn()} onDelete={onDelete} autosaveMs={400} />)
    await screen.findByLabelText('Note text')
    vi.useFakeTimers()
    setEditorText('Note text', 'draft')
    fireEvent.click(screen.getByRole('button', { name: 'Delete note' }))
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Delete' })) })
    expect(screen.getByText('Could not delete: locked')).toBeTruthy()
    expect(getEditorText('Note text')).toBe('draft')
    await act(() => vi.advanceTimersByTimeAsync(400))
    expect(onSave).toHaveBeenCalledWith(expect.objectContaining({ body: 'draft' }))
    expect(screen.getByText('Saved')).toBeTruthy()
    vi.useRealTimers()
  })

  it('renames with the latest body and never saves a stale path afterwards', async () => {
    const onSave = vi.fn(async n => n)
    let finish
    const onRename = vi.fn(() => new Promise((resolve) => { finish = resolve }))
    render(<NotePane note={base} onSave={onSave} onRename={onRename} onDelete={vi.fn()} autosaveMs={400} />)
    await screen.findByLabelText('Note text')
    vi.useFakeTimers()
    setEditorText('Note text', 'draft')
    const title = screen.getByLabelText('Note name')
    fireEvent.change(title, { target: { value: 'F-01' } })
    fireEvent.blur(title)
    expect(onRename).toHaveBeenCalledWith(expect.objectContaining({ body: 'draft' }), 'Findings/F-01.md')
    setEditorText('Note text', 'draft more')
    await act(() => vi.advanceTimersByTimeAsync(800))
    expect(onSave).not.toHaveBeenCalled()
    await act(async () => { finish({ ...base, path: 'Findings/F-01.md' }) })
    await act(() => vi.advanceTimersByTimeAsync(400))
    expect(onSave).toHaveBeenCalledTimes(1)
    expect(onSave).toHaveBeenCalledWith(expect.objectContaining({ path: 'Findings/F-01.md', body: 'draft more' }))
    vi.useRealTimers()
  })

  it('shows an error and restores the name on PATH_TAKEN', async () => {
    const onRename = vi.fn(async () => { throw Object.assign(new Error('taken'), { code: 'PATH_TAKEN' }) })
    render(<NotePane note={base} onSave={vi.fn()} onRename={onRename} onDelete={vi.fn()} />)
    const title = screen.getByLabelText('Note name')
    fireEvent.change(title, { target: { value: 'F-01' } })
    fireEvent.blur(title)
    expect(await screen.findByText('A note with that name already exists')).toBeTruthy()
    expect(title.value).toBe('F-03')
    expect(onRename).toHaveBeenCalledWith(expect.objectContaining({ id: 'n1' }), 'Findings/F-01.md')
  })

  it('asks before deleting', async () => {
    const onDelete = vi.fn(async () => {})
    render(<NotePane note={base} onSave={vi.fn()} onRename={vi.fn()} onDelete={onDelete} />)
    fireEvent.click(screen.getByRole('button', { name: 'Delete note' }))
    expect(onDelete).not.toHaveBeenCalled()
    expect(screen.getByText('Move F-03 to the trash? It stays there for 30 days.')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Delete' }))
    await waitFor(() => expect(onDelete).toHaveBeenCalledWith(base))
  })
  it('does not flash Loading preview… on a remount once the renderer has loaded', async () => {
    const { container, unmount } = render(<NotePane note={base} onSave={vi.fn()} onRename={vi.fn()} onDelete={vi.fn()} />)
    fireEvent.click(screen.getByRole('button', { name: 'Preview' }))
    await waitFor(() => expect(container.querySelector('.rb-note__preview')).not.toBeNull())
    unmount()
    render(<NotePane note={base} onSave={vi.fn()} onRename={vi.fn()} onDelete={vi.fn()} />)
    fireEvent.click(screen.getByRole('button', { name: 'Preview' }))
    expect(screen.queryByText('Loading preview…')).toBeNull()
    expect(document.querySelector('.rb-note__preview')).not.toBeNull()
  })
})

describe('SidePane', () => {
  it('side pane lists properties and flags bad YAML', () => {
    const { rerender } = render(<SidePane note={base} />)
    expect(screen.getByText('severity')).toBeTruthy()
    rerender(<SidePane note={{ ...base, body: '---\na: [\n---\nx' }} />)
    expect(screen.getByText('Properties could not be read: the YAML is invalid')).toBeTruthy()
  })

  it('shows Open report only on an engagement note', async () => {
    const onOpenReport = vi.fn()
    const engagement = { ...base, id: 'e1', path: 'Acme 2026-12/Engagement.md', body: '---\ntype: engagement\nclient: Acme\n---\n' }
    const { rerender } = render(<NotePane note={engagement} onSave={vi.fn()} onRename={vi.fn()} onDelete={vi.fn()} onOpenReport={onOpenReport} linkNotes={[engagement]} />)
    fireEvent.click(await screen.findByRole('button', { name: 'Open report' }))
    expect(onOpenReport).toHaveBeenCalledWith('e1')
    rerender(<NotePane note={base} onSave={vi.fn()} onRename={vi.fn()} onDelete={vi.fn()} onOpenReport={onOpenReport} />)
    expect(screen.queryByRole('button', { name: 'Open report' })).toBeNull()
  })

  it('shows no Open report button on a root-level or second engagement note', async () => {
    const mk = (id, path) => ({ ...base, id, path, body: '---\ntype: engagement\nclient: Acme\n---\n' })
    const root = mk('r1', 'Engagement.md')
    const first = mk('a1', 'Acme/Engagement.md')
    const second = mk('a2', 'Acme/Notes.md')
    const { rerender } = render(<NotePane note={root} linkNotes={[root]} onSave={vi.fn()} onRename={vi.fn()} onDelete={vi.fn()} />)
    await screen.findByLabelText('Note text')
    expect(screen.queryByRole('button', { name: 'Open report' })).toBeNull()
    rerender(<NotePane note={second} linkNotes={[first, second]} onSave={vi.fn()} onRename={vi.fn()} onDelete={vi.fn()} />)
    await screen.findByLabelText('Note text')
    expect(screen.queryByRole('button', { name: 'Open report' })).toBeNull()
  })

  describe('reveal', () => {
    const body = 'alpha\nbeta needle here\ngamma\n'
    const note = { ...base, body }
    const props = { onSave: vi.fn(async n => n), onRename: vi.fn(), onDelete: vi.fn() }
    const reveal = { noteId: 'n1', from: 11, to: 17, text: 'needle', line: 2, nonce: 1 }
    const sel = () => { const { from, to } = getEditorView('Note text').state.selection.main; return [from, to] }

    it('switches Preview to Edit and selects the hit', async () => {
      const onRevealed = vi.fn()
      const { rerender } = render(<NotePane note={note} {...props} />)
      await screen.findByLabelText('Note text')
      fireEvent.click(screen.getByRole('button', { name: 'Preview' }))
      await screen.findByText('alpha', { exact: false })
      rerender(<NotePane note={note} {...props} reveal={reveal} onRevealed={onRevealed} />)
      await screen.findByLabelText('Note text')
      expect(screen.getByRole('button', { name: 'Edit' }).getAttribute('aria-pressed')).toBe('true')
      await waitFor(() => expect(onRevealed).toHaveBeenCalledWith(1))
      expect(sel()).toEqual([11, 17])
    })

    it('a caret reveal leaves a collapsed selection at the end of the item', async () => {
      const onRevealed = vi.fn()
      render(<NotePane note={note} {...props} reveal={{ ...reveal, caret: true }} onRevealed={onRevealed} />)
      await waitFor(() => expect(onRevealed).toHaveBeenCalledWith(1))
      expect(sel()).toEqual([17, 17])
    })

    it('applies a reveal given before the lazy editor mounts', async () => {
      const onRevealed = vi.fn()
      render(<NotePane note={note} {...props} reveal={reveal} onRevealed={onRevealed} />)
      await waitFor(() => expect(onRevealed).toHaveBeenCalledWith(1))
      expect(sel()).toEqual([11, 17])
    })

    it('relocates when the text moved to another line', async () => {
      const onRevealed = vi.fn()
      const moved = { ...base, body: 'new\nnew2\nalpha\nbeta needle here\n' }
      render(<NotePane note={moved} {...props} reveal={reveal} onRevealed={onRevealed} />)
      await waitFor(() => expect(onRevealed).toHaveBeenCalled())
      expect(sel()).toEqual([moved.body.indexOf('needle'), moved.body.indexOf('needle') + 6])
    })

    it('puts the caret at the end of the previous line for a block hit, or 0 at the top', async () => {
      const onRevealed = vi.fn()
      const top = { noteId: 'n1', from: 0, to: 0, text: '', line: 1, block: true, nonce: 6 }
      const { unmount } = render(<NotePane note={note} {...props} reveal={top} onRevealed={onRevealed} />)
      await waitFor(() => expect(onRevealed).toHaveBeenCalledWith(6))
      expect(sel()).toEqual([0, 0])
      unmount()
      const mid = { noteId: 'n1', from: 6, to: 6, text: '', line: 2, block: true, nonce: 7 }
      render(<NotePane note={note} {...props} reveal={mid} onRevealed={onRevealed} />)
      await waitFor(() => expect(onRevealed).toHaveBeenCalledWith(7))
      expect(sel()).toEqual([5, 5])
    })

    it('scrolls the block itself into view, not the caret', async () => {
      const onRevealed = vi.fn()
      const mid = { noteId: 'n1', from: 6, to: 6, text: '', line: 2, block: true, nonce: 8 }
      const { rerender } = render(<NotePane note={note} {...props} />)
      await screen.findByLabelText('Note text')
      const spy = vi.spyOn(getEditorView('Note text'), 'dispatch')
      rerender(<NotePane note={note} {...props} reveal={mid} onRevealed={onRevealed} />)
      await waitFor(() => expect(onRevealed).toHaveBeenCalledWith(8))
      const spec = spy.mock.calls.map(c => c[0]).find(c => c.selection)
      expect([].concat(spec.effects)[0].value.range.from).toBe(6)
    })

    it('keeps the caret at the block start when the line above is a closing fence', async () => {
      const onRevealed = vi.fn()
      const stacked = { ...base, body: '```tool:jwt-debugger\ninput:\n  token: a\n```\n```tool:jwt-debugger\ninput:\n  token: b\n```\n' }
      const second = stacked.body.lastIndexOf('```tool')
      const reveal = { noteId: 'n1', from: second, to: second, text: '', line: 5, block: true, nonce: 9 }
      render(<NotePane note={stacked} {...props} reveal={reveal} onRevealed={onRevealed} />)
      await waitFor(() => expect(onRevealed).toHaveBeenCalledWith(9))
      expect(sel()).toEqual([second, second])
    })

    it('selects the line start for a hit without text and applies a nonce once', async () => {
      const onRevealed = vi.fn()
      const block = { noteId: 'n1', from: 0, to: 0, text: '', line: 2, nonce: 5 }
      const { rerender } = render(<NotePane note={note} {...props} reveal={block} onRevealed={onRevealed} />)
      await waitFor(() => expect(onRevealed).toHaveBeenCalledWith(5))
      expect(sel()).toEqual([6, 6])
      const view = getEditorView('Note text')
      act(() => view.dispatch({ selection: { anchor: 0 } }))
      rerender(<NotePane note={note} {...props} reveal={{ ...block }} onRevealed={onRevealed} />)
      expect(onRevealed).toHaveBeenCalledTimes(1)
      expect(sel()).toEqual([0, 0])
    })
  })
})

describe('NotePane revisions', () => {
  const note = { ...base, body: 'base', rev: 3 }
  const props = (extra = {}) => ({ onRename: vi.fn(), onDelete: vi.fn(), autosaveMs: 400, ...extra })

  it('saves against the revision it opened, then the one each save wrote', async () => {
    const onSave = vi.fn(async (n) => ({ ...n, rev: n.rev + 1 }))
    render(<NotePane note={note} onSave={onSave} {...props()} />)
    await screen.findByLabelText('Note text')
    vi.useFakeTimers()
    setEditorText('Note text', 'one')
    await act(() => vi.advanceTimersByTimeAsync(400))
    setEditorText('Note text', 'two')
    await act(() => vi.advanceTimersByTimeAsync(400))
    expect(onSave.mock.calls.map(([n]) => [n.body, n.rev])).toEqual([['one', 3], ['two', 4]])
  })

  it('queues a save until the one before it has finished', async () => {
    const first = deferred()
    const onSave = vi.fn()
      .mockImplementationOnce(() => first.promise)
      .mockImplementation(async (n) => ({ ...n, rev: n.rev + 1 }))
    render(<NotePane note={note} onSave={onSave} {...props()} />)
    await screen.findByLabelText('Note text')
    vi.useFakeTimers()
    setEditorText('Note text', 'one')
    await act(() => vi.advanceTimersByTimeAsync(400))
    setEditorText('Note text', 'two')
    await act(() => vi.advanceTimersByTimeAsync(400))
    expect(onSave).toHaveBeenCalledTimes(1)
    await act(async () => { first.resolve({ ...note, body: 'one', rev: 4 }) })
    expect(onSave).toHaveBeenCalledTimes(2)
    expect(onSave).toHaveBeenLastCalledWith(expect.objectContaining({ body: 'two', rev: 4 }))
  })

  it('shows a newer version from another tab when nothing is waiting to save, without saving it back', async () => {
    const onSave = vi.fn(async (n) => n)
    const { rerender } = render(<NotePane note={note} onSave={onSave} {...props()} />)
    await screen.findByLabelText('Note text')
    vi.useFakeTimers()
    rerender(<NotePane note={{ ...note, body: 'from the other tab', rev: 4 }} onSave={onSave} {...props()} />)
    await act(() => vi.advanceTimersByTimeAsync(400))
    expect(getEditorText('Note text')).toBe('from the other tab')
    expect(onSave).not.toHaveBeenCalled()
    expect(screen.getByText('Saved')).toBeTruthy()
  })

  it('does not go back to an older list entry that arrives after its own save', async () => {
    const onSave = vi.fn(async (n) => ({ ...n, rev: n.rev + 1 }))
    const { rerender } = render(<NotePane note={note} onSave={onSave} {...props()} />)
    await screen.findByLabelText('Note text')
    vi.useFakeTimers()
    setEditorText('Note text', 'mine')
    await act(() => vi.advanceTimersByTimeAsync(400))
    rerender(<NotePane note={{ ...note, body: 'base', rev: 3 }} onSave={onSave} {...props()} />)
    rerender(<NotePane note={{ ...note, body: 'mine', rev: 4 }} onSave={onSave} {...props()} />)
    expect(getEditorText('Note text')).toBe('mine')
  })

  it('keeps unsaved text over a newer version, then shows that version once its copy is saved', async () => {
    const onSave = vi.fn(async (n) => ({ ...n, body: 'from the other tab', rev: 4, conflict: { copyTitle: 'F-03 (conflict 2026-12-20 0905)', deleted: false } }))
    const { rerender } = render(<NotePane note={note} onSave={onSave} {...props({ autosaveMs: 60000 })} />)
    await screen.findByLabelText('Note text')
    vi.useFakeTimers()
    setEditorText('Note text', 'mine')
    rerender(<NotePane note={{ ...note, body: 'from the other tab', rev: 4 }} onSave={onSave} {...props({ autosaveMs: 60000 })} />)
    expect(getEditorText('Note text')).toBe('mine')
    await act(() => vi.advanceTimersByTimeAsync(60000))
    expect(onSave).toHaveBeenCalledWith(expect.objectContaining({ body: 'mine', rev: 3 }))
    vi.useRealTimers()
    await waitFor(() => expect(getEditorText('Note text')).toBe('from the other tab'))
    expect(screen.getByText('Conflict copy saved')).toBeTruthy()
  })

  it('hands text over on close at the revision the save in flight wrote', async () => {
    const first = deferred()
    const onSave = vi.fn()
      .mockImplementationOnce(() => first.promise)
      .mockImplementation(async (n) => ({ ...n, rev: n.rev + 1 }))
    const { unmount } = render(<NotePane note={note} onSave={onSave} {...props()} />)
    await screen.findByLabelText('Note text')
    vi.useFakeTimers()
    setEditorText('Note text', 'one')
    await act(() => vi.advanceTimersByTimeAsync(400))
    setEditorText('Note text', 'two')
    unmount()
    expect(onSave).toHaveBeenCalledTimes(1)
    await act(async () => { first.resolve({ ...note, body: 'one', rev: 4 }) })
    expect(onSave).toHaveBeenLastCalledWith(expect.objectContaining({ body: 'two', rev: 4 }))
  })

  it('saves a restored draft against the revision it was typed on', async () => {
    const onSave = vi.fn(async (n) => n)
    render(<NotePane note={{ ...note, rev: 7 }} draft="draft text" draftRev={5} onSave={onSave} {...props()} />)
    await screen.findByLabelText('Note text')
    await waitFor(() => expect(onSave).toHaveBeenCalledWith(expect.objectContaining({ body: 'draft text', rev: 5 })))
  })

  it('hands a failed close save over with its base revision', async () => {
    const onUnsaved = vi.fn()
    const onSave = vi.fn(async () => { throw new Error('disk full') })
    const { unmount } = render(<NotePane note={note} onSave={onSave} onUnsaved={onUnsaved} {...props()} />)
    await screen.findByLabelText('Note text')
    setEditorText('Note text', 'typed')
    unmount()
    await waitFor(() => expect(onUnsaved).toHaveBeenCalledWith(expect.objectContaining({ id: 'n1', rev: 3 }), 'typed', expect.any(Error)))
  })

  it('reports the cursor line with the note id', async () => {
    const onCursorLine = vi.fn()
    render(<NotePane note={{ ...base, body: 'abc\n- [ ] Decode' }} onSave={vi.fn()} onRename={vi.fn()} onDelete={vi.fn()} onCursorLine={onCursorLine} />)
    await screen.findByLabelText('Note text')
    expect(onCursorLine).toHaveBeenCalledWith('n1', 1, 'abc')
    act(() => { getEditorView('Note text').dispatch({ selection: { anchor: 6 } }) })
    expect(onCursorLine).toHaveBeenLastCalledWith('n1', 2, '- [ ] Decode')
  })
})
