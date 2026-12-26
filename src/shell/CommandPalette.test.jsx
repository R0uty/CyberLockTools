/* @vitest-environment jsdom */
import React from 'react'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { act, cleanup, configure, createEvent, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import Shell from './Shell.jsx'
import { createMemoryStore } from '../vault/store.js'
import { createNote } from '../vault/note.js'
import { getEditorText, getEditorView } from '../editor/editorTestUtils.js'

configure({ asyncUtilTimeout: 5000 })

function createStorageMock() {
  let store = {}
  return {
    getItem: (key) => (key in store ? store[key] : null),
    setItem: (key, value) => {
      store[key] = String(value)
    },
    removeItem: (key) => {
      delete store[key]
    },
    clear: () => {
      store = {}
    },
  }
}

async function setup() {
  const store = createMemoryStore()
  const v = await store.createVault({ name: 'acme', kind: 'engagement' })
  await store.putNote(createNote({ vaultId: v.id, path: 'Findings/F-03.md', body: '# F-03' }))
  render(<Shell store={store} storageKind="indexeddb" />)
  await screen.findByRole('treeitem', { name: 'F-03' })
  return { store, v }
}

async function openNote() {
  fireEvent.click(await screen.findByRole('treeitem', { name: 'F-03' }))
  await screen.findByLabelText('Note text')
  return getEditorView('Note text')
}

// Fires Ctrl/Cmd+K on `target` and returns whether the browser default was prevented.
function pressK(target, modifier = { ctrlKey: true }) {
  const event = createEvent.keyDown(target, { key: 'k', ...modifier })
  fireEvent(target, event)
  return event.defaultPrevented
}

const palette = () => screen.queryByRole('dialog', { name: 'Command palette' })
const input = () => screen.getByRole('combobox', { name: 'Search commands' })
const list = () => within(screen.getByRole('listbox', { name: 'Commands' }))

// jsdom has no layout. Inserting a block scrolls the editor, which measures text ranges.
const rangeRects = {
  getClientRects: Range.prototype.getClientRects,
  getBoundingClientRect: Range.prototype.getBoundingClientRect,
}

describe('CommandPalette', () => {
  beforeEach(() => {
    Range.prototype.getClientRects = () => []
    Range.prototype.getBoundingClientRect = () => ({ top: 0, left: 0, right: 0, bottom: 0, width: 0, height: 0, x: 0, y: 0 })
    Object.defineProperty(window, 'localStorage', { value: createStorageMock(), configurable: true })
    window.sessionStorage.clear()
    window.localStorage.clear()
  })

  afterEach(() => {
    cleanup()
    for (const [name, original] of Object.entries(rangeRects)) {
      if (original) Range.prototype[name] = original
      else delete Range.prototype[name]
    }
  })

  it('opens with Ctrl+K and Cmd+K', async () => {
    await setup()
    expect(palette()).toBeNull()
    expect(pressK(window)).toBe(true)
    expect(palette()).toBeTruthy()
    expect(palette().getAttribute('aria-modal')).toBe('true')
    expect(document.activeElement).toBe(input())
    fireEvent.keyDown(input(), { key: 'Escape' })
    expect(palette()).toBeNull()
    expect(pressK(window, { metaKey: true })).toBe(true)
    expect(palette()).toBeTruthy()
  })

  it('opens from inside the editor', async () => {
    await setup()
    const view = await openNote()
    act(() => view.contentDOM.focus())
    expect(document.activeElement).toBe(view.contentDOM)
    expect(pressK(view.contentDOM)).toBe(true)
    expect(palette()).toBeTruthy()
  })

  it('Ctrl+Shift+K is left to the editor', async () => {
    await setup()
    const view = await openNote()
    act(() => view.contentDOM.focus())
    expect(getEditorText('Note text')).toBe('# F-03')
    pressK(view.contentDOM, { ctrlKey: true, shiftKey: true })
    expect(palette()).toBeNull()
    // The editor still got the key: CodeMirror's Shift-Mod-k deletes the line.
    expect(getEditorText('Note text')).toBe('')
  })

  it('Ctrl+Alt+K does not open the palette', async () => {
    await setup()
    const view = await openNote()
    act(() => view.contentDOM.focus())
    expect(pressK(view.contentDOM, { ctrlKey: true, altKey: true })).toBe(false)
    expect(palette()).toBeNull()
  })

  it('arrow keys and Enter run the highlighted command', async () => {
    await setup()
    pressK(window)
    fireEvent.change(input(), { target: { value: 'jwt' } })
    const options = list().getAllByRole('option')
    expect(options[0].textContent).toContain('JWT Encoder')
    expect(options[1].textContent).toContain('JWT Debugger')
    expect(input().getAttribute('aria-activedescendant')).toBe(options[0].id)
    fireEvent.keyDown(input(), { key: 'ArrowDown' })
    expect(input().getAttribute('aria-activedescendant')).toBe(options[1].id)
    expect(options[1].getAttribute('aria-selected')).toBe('true')
    fireEvent.keyDown(input(), { key: 'Enter' })
    expect(palette()).toBeNull()
    expect(await screen.findByRole('tab', { name: /JWT Debugger/, selected: true })).toBeTruthy()
  })

  it('Insert block inserts at the cursor', async () => {
    await setup()
    const view = await openNote()
    act(() => view.dispatch({ selection: { anchor: view.state.doc.length } }))
    pressK(window)
    fireEvent.change(input(), { target: { value: 'Insert JWT Debugger' } })
    expect(list().getAllByRole('option')[0].textContent).toContain('Insert JWT Debugger block')
    fireEvent.keyDown(input(), { key: 'Enter' })
    expect(await screen.findByRole('group', { name: 'JWT Debugger' })).toBeTruthy()
    expect(getEditorText('Note text')).toContain('# F-03\n```tool:jwt\n')
    expect(palette()).toBeNull()
  })

  it('has no Insert block entries without an open note', async () => {
    await setup()
    pressK(window)
    fireEvent.change(input(), { target: { value: 'Insert' } })
    expect(list().queryAllByRole('option')).toHaveLength(0)
  })

  it('runs New note and opens it', async () => {
    const { store, v } = await setup()
    pressK(window)
    fireEvent.change(input(), { target: { value: 'new note' } })
    fireEvent.keyDown(input(), { key: 'Enter' })
    expect(await screen.findByRole('tab', { name: /Untitled/, selected: true })).toBeTruthy()
    await waitFor(async () => expect((await store.listNotes(v.id)).map((n) => n.path)).toContain('Untitled.md'))
  })

  it('opens a note and a view by click', async () => {
    await setup()
    pressK(window)
    fireEvent.change(input(), { target: { value: 'skills' } })
    fireEvent.click(list().getByRole('option', { name: /Skills/ }))
    expect(await screen.findByRole('tab', { name: /Skills/, selected: true })).toBeTruthy()
    pressK(window)
    fireEvent.change(input(), { target: { value: 'F-03' } })
    fireEvent.click(list().getByRole('option', { name: /F-03/ }))
    expect(await screen.findByRole('tab', { name: /F-03/, selected: true })).toBeTruthy()
    await screen.findByLabelText('Note text')
  })

  it('Escape returns focus', async () => {
    await setup()
    const view = await openNote()
    act(() => view.contentDOM.focus())
    pressK(view.contentDOM)
    expect(document.activeElement).toBe(input())
    fireEvent.keyDown(input(), { key: 'Escape' })
    expect(palette()).toBeNull()
    expect(document.activeElement).toBe(view.contentDOM)
  })

  it('Ctrl+K again closes it', async () => {
    await setup()
    const view = await openNote()
    act(() => view.contentDOM.focus())
    pressK(view.contentDOM)
    expect(palette()).toBeTruthy()
    expect(pressK(input())).toBe(true)
    expect(palette()).toBeNull()
    expect(document.activeElement).toBe(view.contentDOM)
  })

  it('clicking the backdrop closes it', async () => {
    await setup()
    const trigger = screen.getByRole('button', { name: 'Tools' })
    trigger.focus()
    pressK(window)
    fireEvent.mouseDown(screen.getByTestId('rb-palette-backdrop'))
    expect(palette()).toBeNull()
    expect(document.activeElement).toBe(trigger)
  })

  it('keeps Tab inside the palette', async () => {
    await setup()
    pressK(window)
    const tab = createEvent.keyDown(input(), { key: 'Tab' })
    fireEvent(input(), tab)
    expect(tab.defaultPrevented).toBe(true)
  })

  it('says there is more until something is typed', async () => {
    await setup()
    await openNote()
    pressK(window)
    expect(screen.getByText('Type to find the rest')).toBeTruthy()
    fireEvent.change(input(), { target: { value: 'jwt' } })
    expect(screen.queryByText('Type to find the rest')).toBeNull()
  })

  it('moves focus to the new tab when the old one held it', async () => {
    await setup()
    const view = await openNote()
    act(() => view.contentDOM.focus())
    pressK(view.contentDOM)
    fireEvent.change(input(), { target: { value: 'JWT Debugger' } })
    fireEvent.click(list().getByRole('option', { name: /^JWT Debugger/ }))
    await screen.findByRole('tab', { name: /JWT Debugger/, selected: true })
    expect(document.activeElement).toBe(screen.getByRole('tabpanel'))
  })
})
