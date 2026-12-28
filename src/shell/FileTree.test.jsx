/* @vitest-environment jsdom */
import React from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import FileTree from './FileTree.jsx'

const note = (id, path) => ({ id, path, vaultId: 'v', body: '', createdAt: '', updatedAt: '' })
const notes = [note('n1', 'Findings/F-03.md'), note('n2', 'readme.md')]

afterEach(cleanup)

describe('FileTree', () => {
  it('opens a note when its row is clicked or Enter is pressed', () => {
    const onOpen = vi.fn()
    render(<FileTree notes={notes} activeNoteId={null} onOpen={onOpen} onCreate={() => {}} />)
    const row = screen.getByRole('treeitem', { name: 'F-03' })
    fireEvent.click(row)
    expect(onOpen).toHaveBeenCalledWith('n1')
    fireEvent.keyDown(row, { key: 'Enter' })
    expect(onOpen).toHaveBeenCalledTimes(2)
  })

  it('creates a note in a folder and at the top level', () => {
    const onCreate = vi.fn()
    render(<FileTree notes={notes} activeNoteId={null} onOpen={() => {}} onCreate={onCreate} />)
    fireEvent.click(screen.getByRole('button', { name: 'New note in Findings' }))
    expect(onCreate).toHaveBeenLastCalledWith('Findings')
    fireEvent.click(screen.getByRole('button', { name: 'New note' }))
    expect(onCreate).toHaveBeenLastCalledWith('')
  })

  it('hides children when a folder is collapsed', () => {
    render(<FileTree notes={notes} activeNoteId={null} onOpen={() => {}} onCreate={() => {}} />)
    const toggle = screen.getByRole('button', { name: 'Findings' })
    expect(screen.getByRole('treeitem', { name: 'F-03' })).toBeTruthy()
    fireEvent.click(toggle)
    expect(screen.queryByRole('treeitem', { name: 'F-03' })).toBeNull()
  })

  it('exposes folders as expandable tree items named by the folder', () => {
    render(<FileTree notes={notes} activeNoteId={null} onOpen={() => {}} onCreate={() => {}} />)
    const folder = screen.getByRole('treeitem', { name: 'Findings' })
    expect(folder.getAttribute('aria-expanded')).toBe('true')
    expect(screen.getByRole('treeitem', { name: 'F-03' })).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Findings' }))
    expect(screen.getByRole('treeitem', { name: 'Findings' }).getAttribute('aria-expanded')).toBe('false')
  })

  describe('from the keyboard', () => {
    const many = [note('a', 'A/one.md'), note('b', 'A/two.md'), note('c', 'B/three.md'), note('d', 'top.md')]
    const press = (key, more) => fireEvent.keyDown(document.activeElement, { key, ...more })
    const item = (name) => screen.getByRole('treeitem', { name })
    const focused = () => {
      const label = document.activeElement.getAttribute('aria-labelledby')
      return (label ? document.getElementById(label) : document.activeElement).textContent.replace(/^[▾▸]/, '')
    }
    const stops = () => screen.getAllByRole('treeitem').filter((el) => el.tabIndex === 0)
    const setup = (props) => {
      const onOpen = vi.fn()
      const onCreate = vi.fn()
      render(<FileTree notes={many} activeNoteId={null} onOpen={onOpen} onCreate={onCreate} {...props} />)
      return { onOpen, onCreate }
    }

    it('moves up and down through what is shown, and stops at the ends', () => {
      setup()
      act(() => item('A').focus())
      const seen = [focused()]
      for (let i = 0; i < 6; i += 1) {
        press('ArrowDown')
        seen.push(focused())
      }
      expect(seen).toEqual(['A', 'one', 'two', 'B', 'three', 'top', 'top'])
      press('ArrowUp')
      expect(focused()).toBe('three')
      press('Home')
      expect(focused()).toBe('A')
      press('ArrowUp')
      expect(focused()).toBe('A')
      press('End')
      expect(focused()).toBe('top')
    })

    it('closes and opens folders with left and right', () => {
      setup()
      act(() => item('two').focus())
      press('ArrowLeft')
      expect(focused()).toBe('A')
      press('ArrowLeft')
      expect(item('A').getAttribute('aria-expanded')).toBe('false')
      press('ArrowDown')
      expect(focused()).toBe('B')
      press('ArrowUp')
      press('ArrowRight')
      expect(item('A').getAttribute('aria-expanded')).toBe('true')
      expect(focused()).toBe('A')
      press('ArrowRight')
      expect(focused()).toBe('one')
    })

    it('opens a note and toggles a folder with Enter or Space', () => {
      const { onOpen } = setup()
      act(() => item('one').focus())
      press('Enter')
      press(' ')
      expect(onOpen.mock.calls).toEqual([['a'], ['a']])
      act(() => item('B').focus())
      press('Enter')
      expect(screen.queryByRole('treeitem', { name: 'three' })).toBeNull()
      press(' ')
      expect(item('three')).toBeTruthy()
    })

    it('leaves the buttons in a folder row and the browser shortcuts alone', () => {
      setup()
      const add = screen.getByRole('button', { name: 'New note in A' })
      act(() => add.focus())
      expect(press('Enter')).toBe(true)
      expect(item('A').getAttribute('aria-expanded')).toBe('true')
      act(() => item('A').focus())
      expect(press('ArrowLeft', { altKey: true })).toBe(true)
      expect(item('A').getAttribute('aria-expanded')).toBe('true')
    })

    it('is one Tab stop: the focused row, else the open note, else the first row', () => {
      setup({ activeNoteId: 'c' })
      expect(stops()).toEqual([item('three')])
      act(() => item('A').focus())
      expect(stops()).toEqual([item('A')])
      expect(screen.getByRole('button', { name: 'New note in A' }).tabIndex).toBe(0)
      expect(screen.getByRole('button', { name: 'New note in B' }).tabIndex).toBe(-1)
      act(() => document.activeElement.blur())
      expect(stops()).toEqual([item('three')])
      fireEvent.click(screen.getByRole('button', { name: 'B' }))
      expect(stops()).toEqual([item('A')])
    })
  })

  it('shows an empty state with a working New note button', () => {
    const onCreate = vi.fn()
    render(<FileTree notes={[]} activeNoteId={null} onOpen={() => {}} onCreate={onCreate} />)
    expect(screen.getByText('No notes yet')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'New note' }))
    expect(onCreate).toHaveBeenCalledWith('')
  })
})
