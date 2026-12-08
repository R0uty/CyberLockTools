/* @vitest-environment jsdom */
import React from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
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
    expect(toggle.getAttribute('aria-expanded')).toBe('true')
    fireEvent.click(toggle)
    expect(toggle.getAttribute('aria-expanded')).toBe('false')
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

  it('shows an empty state with a working New note button', () => {
    const onCreate = vi.fn()
    render(<FileTree notes={[]} activeNoteId={null} onOpen={() => {}} onCreate={onCreate} />)
    expect(screen.getByText('No notes yet')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'New note' }))
    expect(onCreate).toHaveBeenCalledWith('')
  })
})
