/* @vitest-environment jsdom */
import React from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import NotePane from './NotePane.jsx'
import SidePane from './SidePane.jsx'

afterEach(cleanup)

const base = { id: 'n1', vaultId: 'v', path: 'Findings/F-03.md', body: '---\nseverity: High\n---\n# F-03\n', createdAt: '', updatedAt: '' }

describe('NotePane', () => {
  it('autosaves edits after the debounce', async () => {
    vi.useFakeTimers()
    const onSave = vi.fn(async n => n)
    render(<NotePane note={base} onSave={onSave} onRename={vi.fn()} onDelete={vi.fn()} autosaveMs={400} />)
    fireEvent.change(screen.getByLabelText('Note text'), { target: { value: 'changed' } })
    expect(onSave).not.toHaveBeenCalled()
    await act(() => vi.advanceTimersByTimeAsync(400))
    expect(onSave).toHaveBeenCalledWith(expect.objectContaining({ body: 'changed' }))
    vi.useRealTimers()
  })

  it('flushes a pending autosave when the note changes or the pane unmounts', () => {
    const onSave = vi.fn(async n => n)
    const { rerender, unmount } = render(<NotePane note={base} onSave={onSave} onRename={vi.fn()} onDelete={vi.fn()} autosaveMs={400} />)
    fireEvent.change(screen.getByLabelText('Note text'), { target: { value: 'one' } })
    rerender(<NotePane note={{ ...base, id: 'n2', path: 'b.md' }} onSave={onSave} onRename={vi.fn()} onDelete={vi.fn()} autosaveMs={400} />)
    expect(onSave).toHaveBeenCalledWith(expect.objectContaining({ id: 'n1', body: 'one' }))
    fireEvent.change(screen.getByLabelText('Note text'), { target: { value: 'two' } })
    unmount()
    expect(onSave).toHaveBeenLastCalledWith(expect.objectContaining({ id: 'n2', body: 'two' }))
  })

  it('preview strips script vectors', () => {
    const evil = { ...base, body: '<img src=x onerror="alert(1)">\n\n[x](javascript:alert(1))\n\n<script>alert(1)</script>' }
    const { container } = render(<NotePane note={evil} onSave={vi.fn()} onRename={vi.fn()} onDelete={vi.fn()} />)
    fireEvent.click(screen.getByRole('button', { name: 'Preview' }))
    expect(container.innerHTML).not.toMatch(/onerror|javascript:|<script/i)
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
    expect(screen.getByText('Delete F-03? This cannot be undone.')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Delete' }))
    expect(onDelete).toHaveBeenCalledWith(base)
  })
})

describe('SidePane', () => {
  it('side pane lists properties and flags bad YAML', () => {
    const { rerender } = render(<SidePane note={base} />)
    expect(screen.getByText('severity')).toBeTruthy()
    rerender(<SidePane note={{ ...base, body: '---\na: [\n---\nx' }} />)
    expect(screen.getByText('Properties could not be read: the YAML is invalid')).toBeTruthy()
  })
})
