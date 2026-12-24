/* @vitest-environment jsdom */
import React from 'react'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, configure, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { undo } from '@codemirror/commands'
import NotePane from '../shell/NotePane.jsx'
import Shell from '../shell/Shell.jsx'
import { imageNearLine } from '../vault/images.js'
import { createMemoryStore } from '../vault/store.js'
import { createNote } from '../vault/note.js'
import { getEditorText, getEditorView, setEditorText } from '../editor/editorTestUtils.js'

configure({ asyncUtilTimeout: 5000 })

const A = `img-${'a'.repeat(32)}.png`
const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3])
const EDITED = new Uint8Array([...PNG, 9, 9])
const ref = (name) => `![shot](attachments/${name})`

// jsdom has no canvas, layout or image decoding.
const { getClientRects, getBoundingClientRect } = Range.prototype
const RealImage = globalThis.Image
beforeAll(() => {
  Range.prototype.getClientRects = () => []
  Range.prototype.getBoundingClientRect = () => ({ top: 0, left: 0, right: 0, bottom: 0, width: 0, height: 0, x: 0, y: 0 })
  globalThis.Image = class {
    naturalWidth = 200
    naturalHeight = 100
    set src(_) { queueMicrotask(() => this.onload()) }
  }
})
afterAll(() => {
  Object.assign(Range.prototype, { getClientRects, getBoundingClientRect })
  globalThis.Image = RealImage
})
beforeEach(() => {
  let made = 0
  URL.createObjectURL = vi.fn(() => `blob:test/${(made += 1)}`)
  URL.revokeObjectURL = vi.fn()
  const context = new Proxy({}, { get: (t, k) => t[k] ?? (() => {}), set: (t, k, v) => { t[k] = v; return true } })
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(context)
  vi.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation((done) => done(new Blob([EDITED], { type: 'image/png' })))
})
afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

async function shell(body, others = {}) {
  const store = createMemoryStore()
  const v = await store.createVault({ name: 'acme', kind: 'engagement' })
  await store.putNote(createNote({ vaultId: v.id, path: 'Note.md', body }))
  for (const [path, text] of Object.entries(others)) await store.putNote(createNote({ vaultId: v.id, path, body: text }))
  await store.putImage({ vaultId: v.id, name: A, type: 'image/png', data: PNG })
  render(<Shell store={store} storageKind="indexeddb" />)
  fireEvent.click(await screen.findByRole('treeitem', { name: 'Note' }))
  await screen.findByLabelText('Note text')
  const stored = async () => (await store.listNotes(v.id)).find((n) => n.path === 'Note.md').body
  return { store, v, stored }
}

async function openEditor() {
  fireEvent.click(screen.getByRole('button', { name: 'Edit image' }))
  return screen.findByLabelText('Image to edit')
}

async function cover() {
  const canvas = await openEditor()
  fireEvent.keyDown(canvas, { key: 'ArrowRight' })
  fireEvent.keyDown(canvas, { key: 'Enter' })
  expect(screen.getByText('1 change')).toBeTruthy()
  fireEvent.click(screen.getByRole('button', { name: 'Save image' }))
}

describe('imageNearLine', () => {
  const B = A.replaceAll('a', 'b')
  const text = ['x', ref(A), '', 'y', ref(B), 'z'].join('\n')
  it('takes the image on the line, else the one above, else the one below', () => {
    expect([1, 2, 4, 5, 6, 99].map((line) => imageNearLine(text, line))).toEqual([A, A, A, B, B, B])
    expect(imageNearLine('none', 1)).toBeNull()
  })
})

describe('editing an image', () => {
  it('replaces every mention, saves the note, and deletes the original for good', async () => {
    const { store, v, stored } = await shell(`${ref(A)}\n\n${ref(A)}`)
    await cover()
    await waitFor(async () => expect(await store.listImageNames(v.id)).not.toContain(A))
    const [name] = await store.listImageNames(v.id)
    expect([...(await store.getImage(v.id, name)).data]).toEqual([...EDITED])
    expect(await stored()).toBe(`${ref(name)}\n\n${ref(name)}`)
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(screen.queryByRole('alert')).toBeNull()
    undo(getEditorView('Note text'))
    expect(getEditorText('Note text')).not.toContain(A)
  })

  it('keeps an original another note uses, and says so', async () => {
    const { store, v } = await shell(ref(A), { 'Other.md': ref(A) })
    await cover()
    expect((await screen.findByRole('alert')).textContent).toMatch(/original is still stored/)
    expect(await store.listImageNames(v.id)).toHaveLength(2)
  })

  it.each(['Preview', 'another note'])('still says so after going to %s meanwhile', async (where) => {
    const { store } = await shell(ref(A), { 'Other.md': ref(A) })
    const real = store.listNotes
    let release
    const gate = new Promise((resolve) => { release = resolve })
    const canvas = await openEditor()
    fireEvent.keyDown(canvas, { key: 'ArrowRight' })
    store.listNotes = async (id) => { await gate; return real(id) }
    fireEvent.click(screen.getByRole('button', { name: 'Save image' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    if (where === 'Preview') fireEvent.click(screen.getByRole('button', { name: 'Preview' }))
    else fireEvent.click(screen.getByRole('treeitem', { name: 'Other' }))
    release()
    expect((await screen.findByRole('alert')).textContent).toMatch(/original is still stored/)
  })

  it('keeps the original when a note could not be read', async () => {
    const { store, v } = await shell(ref(A))
    store.damagedCount = () => 1
    await cover()
    expect((await screen.findByRole('alert')).textContent).toMatch(/original is still stored/)
    expect(await store.listImageNames(v.id)).toContain(A)
  })

  it('keeps the original when the note would not save', async () => {
    const { store, v, stored } = await shell(ref(A))
    store.putNote = async () => { throw new Error('disk full') }
    await cover()
    expect((await screen.findByRole('alert')).textContent).toMatch(/original is still stored/)
    expect(await store.listImageNames(v.id)).toContain(A)
    expect(await stored()).toBe(ref(A))
  })

  it('changes nothing when the image left the note meanwhile', async () => {
    const { store, v } = await shell(ref(A))
    await openEditor()
    setEditorText('Note text', 'gone')
    const canvas = screen.getByLabelText('Image to edit')
    fireEvent.keyDown(canvas, { key: 'ArrowUp' })
    fireEvent.keyDown(canvas, { key: 'Enter' })
    fireEvent.click(screen.getByRole('button', { name: 'Save image' }))
    expect((await screen.findByRole('alert')).textContent).toMatch(/nothing was changed/)
    expect(await store.listImageNames(v.id)).toEqual([A])
  })

  it('keeps the drawing when storing fails', async () => {
    const { store, v } = await shell(ref(A))
    store.putImage = async () => { throw new DOMException('full', 'QuotaExceededError') }
    await cover()
    expect((await screen.findByRole('alert')).textContent).toBe('This browser is out of storage space.')
    expect(screen.getByText('1 change')).toBeTruthy()
    expect(await store.listImageNames(v.id)).toEqual([A])
  })
})

describe('a box that is drawn but not set', () => {
  const fills = () => {
    const calls = []
    HTMLCanvasElement.prototype.getContext.mockImplementation(() => ({
      drawImage() {}, clearRect() {}, strokeRect() {}, setLineDash() {}, fillRect: (...r) => calls.push(r),
    }))
    return calls
  }

  it('is saved too, so nothing shown covered ends up visible', async () => {
    const calls = fills()
    const { store, v } = await shell(ref(A))
    const canvas = await openEditor()
    fireEvent.keyDown(canvas, { key: 'ArrowRight' })
    const save = screen.getByRole('button', { name: 'Save image' })
    expect(save.disabled).toBe(false)
    calls.length = 0
    fireEvent.click(save)
    await waitFor(async () => expect(await store.listImageNames(v.id)).not.toContain(A))
    expect(calls).toContainEqual([80, 40, 40, 20])
  })

  it('is kept when the tool changes', async () => {
    await shell(ref(A))
    fireEvent.keyDown(await openEditor(), { key: 'ArrowRight' })
    fireEvent.click(screen.getByLabelText('Crop'))
    expect(screen.getByText('1 change')).toBeTruthy()
  })
})

describe('the dialog', () => {
  it('draws with the pointer, undoes, and cancels without storing anything', async () => {
    const { store, v } = await shell(ref(A))
    const canvas = await openEditor()
    canvas.getBoundingClientRect = () => ({ left: 0, top: 0, width: 200, height: 100 })
    const at = (type, clientX, clientY) => fireEvent(canvas, new MouseEvent(type, { clientX, clientY, button: 0, bubbles: true }))
    const save = screen.getByRole('button', { name: 'Save image' })
    expect(save.disabled).toBe(true)
    at('pointerdown', 10, 10); at('pointerup', 10, 10)
    expect(save.disabled).toBe(true)
    at('pointerdown', 10, 10); at('pointermove', 30, 30); at('pointerup', 60, 40)
    fireEvent.click(screen.getByLabelText('Crop'))
    at('pointerdown', 0, 0); at('pointerup', 100, 50)
    expect(screen.getByText('2 changes')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Undo last' }))
    expect(screen.getByText('1 change')).toBeTruthy()
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Cancel' }))
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(await store.listImageNames(v.id)).toEqual([A])
  })

  it('Escape drops a box being drawn first, then closes; Tab stays inside', async () => {
    await shell(ref(A))
    const canvas = await openEditor()
    fireEvent.keyDown(canvas, { key: 'ArrowRight' })
    fireEvent.keyDown(canvas, { key: 'Escape' })
    expect(screen.getByRole('dialog')).toBeTruthy()
    screen.getByLabelText('Cover').focus()
    fireEvent.keyDown(document.activeElement, { key: 'Tab', shiftKey: true })
    expect(document.activeElement.textContent).toBe('Cancel')
    // A browser gives Tab only the chosen radio, so with Crop chosen that is the first stop.
    fireEvent.click(screen.getByLabelText('Crop'))
    screen.getByLabelText('Crop').focus()
    fireEvent.keyDown(document.activeElement, { key: 'Tab', shiftKey: true })
    expect(document.activeElement.textContent).toBe('Cancel')
    fireEvent.keyDown(canvas, { key: 'Escape' })
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('says when the image is missing, and offers no button without images', async () => {
    const store = createMemoryStore()
    const note = { ...createNote({ vaultId: 'v', path: 'a.md', body: ref(A) }), rev: 1 }
    const props = { store, onSave: vi.fn(async (n) => n), onRename: vi.fn(), onDelete: vi.fn() }
    const { rerender } = render(<NotePane note={note} {...props} />)
    await screen.findByLabelText('Note text')
    fireEvent.click(screen.getByRole('button', { name: 'Edit image' }))
    expect((await screen.findByRole('alert')).textContent).toBe('This image is not stored in this browser.')
    expect(screen.getByRole('button', { name: 'Save image' }).disabled).toBe(true)
    rerender(<NotePane note={{ ...note, id: 'n2', body: 'text' }} {...props} />)
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(screen.queryByRole('button', { name: 'Edit image' })).toBeNull()
  })
})
