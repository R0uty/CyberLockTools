/* @vitest-environment jsdom */
import React from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import NotePane from './NotePane.jsx'

vi.mock('./previewHtml.js', () => { throw new Error('chunk failed') })

afterEach(cleanup)

describe('NotePane preview load failure', () => {
  it('shows Preview could not be loaded when the renderer chunk fails', async () => {
    const note = { id: 'n1', vaultId: 'v', path: 'A.md', body: 'x', createdAt: '', updatedAt: '' }
    render(<NotePane note={note} onSave={vi.fn()} onRename={vi.fn()} onDelete={vi.fn()} />)
    fireEvent.click(screen.getByRole('button', { name: 'Preview' }))
    expect((await screen.findByRole('alert')).textContent).toBe('Preview could not be loaded')
  })
})
