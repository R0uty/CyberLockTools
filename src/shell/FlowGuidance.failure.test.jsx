/* @vitest-environment jsdom */
import React from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, render, screen } from '@testing-library/react'
import { createNote } from '../vault/note.js'

afterEach(() => {
  cleanup()
  vi.doUnmock('../data/flowGuidance.js')
  vi.resetModules()
})

describe('flow guidance load failure', () => {
  it('keeps the rest of the side pane and says the guidance could not be loaded', async () => {
    vi.resetModules()
    vi.doMock('../data/flowGuidance.js', () => { throw new Error('chunk failed') })
    const { default: SidePane } = await import('./SidePane.jsx')
    const note = createNote({ vaultId: 'v', path: 'F.md', body: '---\nflow: decode\n---\n- [ ] Decode\n', id: 'F.md' })
    render(<SidePane note={note} notes={[note]} cursor={null} />)
    expect(await screen.findByText('Guidance could not be loaded')).toBeTruthy()
    expect(screen.getByRole('heading', { name: 'Properties' })).toBeTruthy()
    expect(screen.getByRole('heading', { name: 'Backlinks' })).toBeTruthy()
  })
})
