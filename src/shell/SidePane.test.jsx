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

describe('SidePane outline and long fences', () => {
  it('keeps a ```` fence open across an inner ``` line', () => {
    const target = mk('Target.md', '# Top\n````\n```\n# Hidden\n[[Recon]]\n````\n## After')
    const recon = mk('Recon.md')
    render(<SidePane note={target} notes={[target, recon]} onOpenNote={() => {}} />)
    const items = screen.getAllByRole('listitem').map((li) => li.textContent)
    expect(items).toEqual(['Top', 'After'])
    cleanup()
    render(<SidePane note={recon} notes={[target, recon]} onOpenNote={() => {}} />)
    expect(screen.getByText('No backlinks')).toBeTruthy()
  })

  it('finds links after a properly closed ```` fence', () => {
    const target = mk('Target.md')
    const a = mk('Alpha.md', '````\n```\n````\nsee [[Target]]')
    render(<SidePane note={target} notes={[target, a]} onOpenNote={() => {}} />)
    expect(screen.getByRole('button', { name: /Alpha/ }).textContent).toContain('see [[Target]]')
  })
})

describe('SidePane text', () => {
  it('shows lists, dates and empty properties as plain text', () => {
    const note = mk('N.md', '---\ntags:\n  - web\n  - api\ndate: 2026-12-26\nat: 2026-12-26T10:30:00Z\nowner:\nmap: {a: 1}\n---\n')
    const { container } = render(<SidePane note={note} notes={[note]} />)
    expect([...container.querySelectorAll('dd')].map((dd) => dd.textContent)).toEqual(['web, api', '2026-12-26', '2026-12-26 10:30 UTC', '', '{"a":1}'])
  })

  it('shows headings without their Markdown marks', () => {
    const note = mk('N.md', '# **Bold** and `code`\n## See [[Recon|the notes]] and [site](https://example.com)\n## [[Loot#Keys]] *now*\n## snake_case_name 2*3*4')
    render(<SidePane note={note} notes={[note]} />)
    expect(screen.getAllByRole('listitem').map((li) => li.textContent)).toEqual(['Bold and code', 'See the notes and site', 'Loot#Keys now', 'snake_case_name 2*3*4'])
  })
})
