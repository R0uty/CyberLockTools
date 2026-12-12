/* @vitest-environment jsdom */
import React from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import SidePane from './SidePane.jsx'
import { createNote } from '../vault/note.js'

afterEach(cleanup)

const mk = (path, body = '') => createNote({ vaultId: 'v', path, body, id: path })

describe('SidePane backlinks', () => {
  it('shows the heading and the empty state', () => {
    const target = mk('Target.md')
    render(<SidePane note={target} notes={[target]} onOpenNote={() => {}} />)
    expect(screen.getByRole('heading', { name: 'Backlinks' })).toBeTruthy()
    expect(screen.getByText('No backlinks')).toBeTruthy()
  })

  it('lists linking notes with their line and opens one on click', () => {
    const target = mk('Target.md')
    const a = mk('Findings/Alpha.md', 'see [[Target]] here')
    const b = mk('Beta.md', 'x\n[[target|t]]')
    const onOpenNote = vi.fn()
    render(<SidePane note={target} notes={[target, a, b]} onOpenNote={onOpenNote} />)
    const alpha = screen.getByRole('button', { name: /Alpha/ })
    expect(alpha.textContent).toContain('see [[Target]] here')
    expect(screen.getByRole('button', { name: /Beta/ }).textContent).toContain('[[target|t]]')
    expect(screen.queryByText('No backlinks')).toBeNull()
    fireEvent.click(alpha)
    expect(onOpenNote).toHaveBeenCalledWith('Findings/Alpha.md')
  })

  it('ignores links inside code blocks', () => {
    const target = mk('Target.md')
    const a = mk('Alpha.md', '```\n[[Target]]\n```')
    render(<SidePane note={target} notes={[target, a]} onOpenNote={() => {}} />)
    expect(screen.getByText('No backlinks')).toBeTruthy()
  })
})
