/* @vitest-environment jsdom */
import React from 'react'
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createNote } from '../vault/note.js'
import { layoutGraph } from './layout.js'
import GraphView from './GraphView.jsx'
import { clearLayoutCache } from './layoutCache.js'

vi.mock('./layout.js', async (importOriginal) => {
  const original = await importOriginal()
  return { ...original, layoutGraph: vi.fn(original.layoutGraph) }
})

const mk = (name, body = '') => createNote({ vaultId: 'v', path: `${name}.md`, body, id: name })
// A - B - C - D chain plus a loner E.
const chain = () => [mk('A', '[[B]]'), mk('B', '[[C]]'), mk('C', '[[D]]'), mk('D'), mk('E')]

beforeEach(() => clearLayoutCache())

afterEach(() => {
  cleanup()
  vi.mocked(layoutGraph).mockClear()
})

const listButtons = () => within(screen.getByRole('list', { name: 'Notes in graph' })).getAllByRole('button')
const graphSvg = () => screen.getByRole('img', { name: 'Link graph' })

describe('GraphView fit', () => {
  it('does not let an unlinked note stretch the Whole vault view', () => {
    render(<GraphView notes={chain()} focusId={null} onOpenNote={() => {}} />)
    const w = Number(graphSvg().getAttribute('viewBox').split(/\s+/)[2])
    expect(w).toBeLessThanOrEqual(500)
  })
})

describe('GraphView scope', () => {
  it('opens around the focus note, showing only its neighbourhood', () => {
    render(<GraphView notes={chain()} focusId="A" onOpenNote={() => {}} />)
    const group = screen.getByRole('radiogroup', { name: 'Graph scope' })
    expect(within(group).getByRole('radio', { name: 'Around this note' }).checked).toBe(true)
    expect(listButtons()).toHaveLength(3)
  })

  it('lists every note on Whole vault', () => {
    render(<GraphView notes={chain()} focusId="A" onOpenNote={() => {}} />)
    fireEvent.click(screen.getByRole('radio', { name: 'Whole vault' }))
    expect(listButtons()).toHaveLength(5)
    expect(graphSvg().querySelectorAll('circle')).toHaveLength(5)
  })

  it.each([[null], ['nope']])('starts on Whole vault with Around disabled for focus %s', (focusId) => {
    render(<GraphView notes={chain()} focusId={focusId} onOpenNote={() => {}} />)
    expect(screen.getByRole('radio', { name: 'Whole vault' }).checked).toBe(true)
    expect(screen.getByRole('radio', { name: 'Around this note' }).disabled).toBe(true)
    expect(listButtons()).toHaveLength(5)
  })

  it('falls back to Whole vault when the focus note disappears', () => {
    const notes = chain()
    const { rerender } = render(<GraphView notes={notes} focusId="A" onOpenNote={() => {}} />)
    expect(listButtons()).toHaveLength(3)
    rerender(<GraphView notes={notes.filter((n) => n.id !== 'A')} focusId="A" onOpenNote={() => {}} />)
    expect(screen.getByRole('radio', { name: 'Whole vault' }).checked).toBe(true)
    expect(listButtons()).toHaveLength(4)
  })
})

describe('GraphView controlled scope', () => {
  it('uses the scope prop and reports changes', () => {
    const onScopeChange = vi.fn()
    render(<GraphView notes={chain()} focusId="A" scope="whole" onScopeChange={onScopeChange} onOpenNote={() => {}} />)
    expect(screen.getByRole('radio', { name: 'Whole vault' }).checked).toBe(true)
    fireEvent.click(screen.getByRole('radio', { name: 'Around this note' }))
    expect(onScopeChange).toHaveBeenCalledWith('around')
  })
})

describe('GraphView list', () => {
  it('sorts by degree then title and labels with the link count', () => {
    render(<GraphView notes={chain()} focusId={null} onOpenNote={() => {}} />)
    expect(listButtons().map((b) => b.textContent)).toEqual([
      'B, 2 links', 'C, 2 links', 'A, 1 link', 'D, 1 link', 'E, 0 links',
    ])
  })

  it('opens a note on click, and the entries are native buttons reachable by Tab', () => {
    const onOpenNote = vi.fn()
    render(<GraphView notes={chain()} focusId={null} onOpenNote={onOpenNote} />)
    fireEvent.click(screen.getByRole('button', { name: 'E, 0 links' }))
    expect(onOpenNote).toHaveBeenLastCalledWith('E')
    // Native buttons: the browser turns Enter into a click.
    const button = screen.getByRole('button', { name: 'D, 1 link' })
    expect(button.tagName).toBe('BUTTON')
    expect(button.tabIndex).toBe(0)
    fireEvent.click(button)
    expect(onOpenNote).toHaveBeenLastCalledWith('D')
  })
})

describe('GraphView drawing', () => {
  it('draws a circle per note and a line per edge, marking the focus', () => {
    render(<GraphView notes={chain()} focusId="B" onOpenNote={() => {}} />)
    const svg = graphSvg()
    expect(svg.querySelectorAll('circle')).toHaveLength(4)
    expect(svg.querySelectorAll('line')).toHaveLength(3)
    expect(svg.querySelectorAll('circle.is-focus')).toHaveLength(1)
    expect(svg.querySelectorAll('line.is-near')).toHaveLength(2)
    expect(svg.querySelector('circle.is-focus title').textContent).toBe('B')
  })

  it('opens a note when its circle is clicked', () => {
    const onOpenNote = vi.fn()
    render(<GraphView notes={chain()} focusId={null} onOpenNote={onOpenNote} />)
    fireEvent.click(graphSvg().querySelectorAll('circle')[0])
    expect(onOpenNote).toHaveBeenCalledWith('A')
  })

  it('shows empty states', () => {
    const { rerender } = render(<GraphView notes={[]} focusId={null} onOpenNote={() => {}} />)
    expect(screen.getByText('No notes in this vault yet')).not.toBeNull()
    rerender(<GraphView notes={[mk('X'), mk('Y')]} focusId={null} onOpenNote={() => {}} />)
    expect(screen.getByText('No links yet. Link notes with [[Note name]] to see them here.')).not.toBeNull()
    expect(graphSvg().querySelectorAll('circle')).toHaveLength(2)
  })

  it('names the right empty state for the scope', () => {
    const notes = [mk('A', '[[B]]'), mk('B'), mk('Lone')]
    render(<GraphView notes={notes} focusId="Lone" onOpenNote={() => {}} />)
    expect(screen.getByText('This note has no links yet.')).not.toBeNull()
    expect(screen.queryByText(/^No links yet/)).toBeNull()
    fireEvent.click(screen.getByRole('radio', { name: 'Whole vault' }))
    expect(screen.queryByText('This note has no links yet.')).toBeNull()
  })

  it('says when the whole vault is capped', () => {
    const notes = Array.from({ length: 3000 }, (_, i) => mk(`n${i}`))
    render(<GraphView notes={notes} focusId={null} onOpenNote={() => {}} />)
    expect(screen.getByText('Showing the 1500 most-linked of 3000 notes')).not.toBeNull()
    expect(graphSvg().querySelectorAll('circle')).toHaveLength(1500)
  })
})

describe('GraphView layout memo', () => {
  it('re-lays out only when the link structure changes', () => {
    const notes = chain()
    const { rerender } = render(<GraphView notes={notes} focusId={null} onOpenNote={() => {}} />)
    const calls = vi.mocked(layoutGraph).mock.calls.length
    expect(calls).toBeGreaterThan(0)

    const edited = notes.map((n) => (n.id === 'D' ? { ...n, body: 'plain words' } : n))
    rerender(<GraphView notes={edited} focusId={null} onOpenNote={() => {}} />)
    expect(vi.mocked(layoutGraph).mock.calls.length).toBe(calls)

    const linked = edited.map((n) => (n.id === 'D' ? { ...n, body: '[[A]]' } : n))
    rerender(<GraphView notes={linked} focusId={null} onOpenNote={() => {}} />)
    expect(vi.mocked(layoutGraph).mock.calls.length).toBe(calls + 1)
  })
})

describe('GraphView layout cache', () => {
  it('does not lay out again when remounted or when the scope toggles back', () => {
    const notes = chain()
    const first = render(<GraphView notes={notes} focusId="A" onOpenNote={() => {}} />)
    fireEvent.click(screen.getByRole('radio', { name: 'Whole vault' }))
    fireEvent.click(screen.getByRole('radio', { name: 'Around this note' }))
    first.unmount()
    const calls = vi.mocked(layoutGraph).mock.calls.length
    render(<GraphView notes={notes} focusId="A" scope="whole" onOpenNote={() => {}} />)
    expect(vi.mocked(layoutGraph).mock.calls.length).toBe(calls)
  })
})

describe('GraphView zoom', () => {
  it('ignores a horizontal-only wheel swipe and zooms on a vertical one', () => {
    render(<GraphView notes={chain()} focusId={null} onOpenNote={() => {}} />)
    const before = graphSvg().getAttribute('viewBox')
    const swipe = new WheelEvent('wheel', { deltaX: 40, deltaY: 0, cancelable: true, bubbles: true })
    graphSvg().dispatchEvent(swipe)
    expect(swipe.defaultPrevented).toBe(false)
    expect(graphSvg().getAttribute('viewBox')).toBe(before)
    const scroll = new WheelEvent('wheel', { deltaY: -100, cancelable: true, bubbles: true })
    fireEvent(graphSvg(), scroll)
    expect(graphSvg().getAttribute('viewBox')).not.toBe(before)
  })

  it('keeps labels the same size on screen when zooming', () => {
    render(<GraphView notes={chain()} focusId="A" onOpenNote={() => {}} />)
    const svg = graphSvg()
    const size = () => parseFloat(svg.querySelector('.rb-graph__label').parentElement.parentElement.style.fontSize)
    const perUnit = () => 1000 / Number(svg.getAttribute('viewBox').split(' ')[2])
    const before = size() * perUnit()
    fireEvent.click(screen.getByRole('button', { name: 'Zoom in' }))
    fireEvent.click(screen.getByRole('button', { name: 'Zoom in' }))
    expect(size() * perUnit()).toBeCloseTo(before, 5)
    expect(before).toBeCloseTo(13, 5)
  })

  it('changes the viewBox with the buttons and resets', () => {
    render(<GraphView notes={chain()} focusId={null} onOpenNote={() => {}} />)
    const first = graphSvg().getAttribute('viewBox')
    fireEvent.click(screen.getByRole('button', { name: 'Zoom in' }))
    const zoomedIn = graphSvg().getAttribute('viewBox')
    expect(zoomedIn).not.toBe(first)
    fireEvent.click(screen.getByRole('button', { name: 'Zoom out' }))
    fireEvent.click(screen.getByRole('button', { name: 'Zoom out' }))
    expect(graphSvg().getAttribute('viewBox')).not.toBe(first)
    expect(graphSvg().getAttribute('viewBox')).not.toMatch(/NaN/)
    fireEvent.click(screen.getByRole('button', { name: 'Reset view' }))
    expect(graphSvg().getAttribute('viewBox')).toBe(first)
  })

  it('fits a small graph: the initial viewBox is narrower than the layout space', () => {
    render(<GraphView notes={[mk('A', '[[B]]'), mk('B')]} focusId={null} onOpenNote={() => {}} />)
    const [x, y, w, h] = graphSvg().getAttribute('viewBox').split(' ').map(Number)
    expect(w).toBeLessThan(1000)
    expect(w).toBeGreaterThanOrEqual(300)
    expect(h).toBeCloseTo(w * 0.7)
    expect(x).toBeGreaterThanOrEqual(0)
    expect(y).toBeGreaterThanOrEqual(0)
    expect(x + w).toBeLessThanOrEqual(1000)
    expect(y + h).toBeLessThanOrEqual(700)
  })
})
