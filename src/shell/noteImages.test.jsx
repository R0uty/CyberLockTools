/* @vitest-environment jsdom */
import React from 'react'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, configure, createEvent, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import NotePane from './NotePane.jsx'
import Shell from './Shell.jsx'
import ReportView from '../report/ReportView.jsx'
import { renderPreview } from './previewHtml.js'
import { createMemoryStore } from '../vault/store.js'
import { createNote } from '../vault/note.js'
import { getEditorText, getEditorView } from '../editor/editorTestUtils.js'

configure({ asyncUtilTimeout: 5000 })

const A = `img-${'a'.repeat(32)}.png`
const B = `img-${'b'.repeat(32)}.png`
const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3])
const png = (name = 'image.png') => new File([PNG], name, { type: 'image/png' })
const ref = (name, alt = 'shot') => `![${alt}](attachments/${name})`

// jsdom has no layout, and CodeMirror measures text after an insert.
const { getClientRects, getBoundingClientRect } = Range.prototype
beforeAll(() => {
  Range.prototype.getClientRects = () => []
  Range.prototype.getBoundingClientRect = () => ({ top: 0, left: 0, right: 0, bottom: 0, width: 0, height: 0, x: 0, y: 0 })
})
afterAll(() => Object.assign(Range.prototype, { getClientRects, getBoundingClientRect }))

let made
beforeEach(() => {
  made = 0
  URL.createObjectURL = vi.fn(() => `blob:test/${(made += 1)}`)
  URL.revokeObjectURL = vi.fn()
  window.localStorage?.clear?.()
})
afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

describe('renderPreview with images', () => {
  const imageUrl = (name) => ({ [A]: 'blob:test/a', [B]: null })[name]

  it('shows a stored image, and says when one is missing or loading', () => {
    expect(renderPreview(ref(A), { imageUrl })).toContain('src="blob:test/a"')
    expect(renderPreview(ref(B), { imageUrl })).toContain('[image not found]')
    expect(renderPreview(ref(`img-${'c'.repeat(32)}.png`), { imageUrl })).toContain('[loading image…]')
    expect(renderPreview(ref(A))).toContain('[image not found]')
  })

  it('never leaves a path the browser would request', () => {
    const hostile = [
      ref(B), ref(`../${A}`), '![x](attachments/other.png)', '![x](/x.png)', `![x](https://evil.test/attachments/${A})`,
      `<img src="attachments/${A}" srcset="https://evil.test/x 2x">`, `<video src="attachments/${A}"></video>`,
    ].join('\n\n')
    const doc = new DOMParser().parseFromString(renderPreview(hostile, { imageUrl }), 'text/html')
    for (const el of doc.querySelectorAll('[src], [srcset]')) expect(el.getAttribute('src')).toMatch(/^blob:/)
    expect(doc.body.innerHTML).not.toContain('evil.test')
  })
})

async function pane(body = '', extra = {}) {
  const store = createMemoryStore()
  await store.createVault({ id: 'v', name: 'v', kind: 'personal' })
  const note = { ...createNote({ vaultId: 'v', path: 'a.md', body }), rev: 1 }
  const onSave = vi.fn(async (n) => n)
  const props = { note, store, onSave, onRename: vi.fn(), onDelete: vi.fn(), ...extra }
  const utils = render(<NotePane {...props} />)
  await screen.findByLabelText('Note text')
  return { store, note, onSave, props, ...utils }
}

function paste(files, text = '') {
  const target = screen.getByLabelText('Note text')
  const event = createEvent.paste(target, { clipboardData: { files, getData: (type) => (type === 'text/plain' ? text : ''), types: [] } })
  fireEvent(target, event)
  return event
}

describe('adding images to a note', () => {
  it('stores a pasted image, writes its Markdown and shows it', async () => {
    const { store, container } = await pane()
    paste([png()])
    await waitFor(() => expect(getEditorText('Note text')).toMatch(/^!\[Screenshot [\d-]+ [\d:]+\]\(attachments\/img-[0-9a-f]{32}\.png\)\n$/))
    const [name] = await store.listImageNames('v')
    expect(getEditorText('Note text')).toContain(name)
    await waitFor(() => expect(container.querySelector('img.rb-md-image')?.getAttribute('src')).toMatch(/^blob:/))
  })

  it('leaves a paste that also has text to the editor', async () => {
    const { store } = await pane()
    paste([png()], 'cells')
    await act(() => new Promise((resolve) => setTimeout(resolve, 20)))
    expect(await store.listImageNames('v')).toEqual([])
  })

  it('adds dropped files and files picked with Add image', async () => {
    const { store } = await pane()
    fireEvent.change(screen.getByLabelText('Image files'), { target: { files: [png('login.png')] } })
    await waitFor(() => expect(getEditorText('Note text')).toContain('![login]'))
    getEditorView('Note text').posAtCoords = () => 0
    fireEvent.drop(screen.getByLabelText('Note text'), { dataTransfer: { files: [png('first.png')], getData: () => '' } })
    await waitFor(() => expect(getEditorText('Note text')).toMatch(/^!\[first\]/))
    expect(await store.listImageNames('v')).toHaveLength(2)
  })

  it('says why a file was refused and still adds the good one', async () => {
    const { store } = await pane()
    paste([png('good.png'), new File(['<svg/>'], 'x.svg', { type: 'image/svg+xml' })])
    expect((await screen.findByRole('alert')).textContent).toBe('Could not add image: Only PNG, JPEG, GIF and WebP images can be added.')
    expect(getEditorText('Note text')).toContain('![good]')
    expect(await store.listImageNames('v')).toHaveLength(1)
  })

  it('says when the browser is out of space', async () => {
    const { store } = await pane()
    store.putImage = async () => { throw new DOMException('full', 'QuotaExceededError') }
    paste([png()])
    expect((await screen.findByRole('alert')).textContent).toBe('Could not add image: this browser is out of storage space')
    expect(getEditorText('Note text')).toBe('')
  })

  it('takes the image back when the editor closed before it was stored', async () => {
    const { store } = await pane()
    const real = store.putImage
    let release
    const gate = new Promise((resolve) => { release = resolve })
    store.putImage = async (image) => { await gate; return real(image) }
    paste([png()])
    fireEvent.click(screen.getByRole('button', { name: 'Preview' }))
    release()
    expect((await screen.findByRole('alert')).textContent).toMatch(/^Image not added/)
    expect(await store.listImageNames('v')).toEqual([])
  })

  it('shows images in Preview and frees them on close', async () => {
    const { store, container, unmount, props, rerender } = await pane()
    await store.putImage({ vaultId: 'v', name: A, type: 'image/png', data: PNG })
    rerender(<NotePane {...props} note={{ ...props.note, id: 'n2', body: `${ref(A)}\n\n${ref(B)}` }} />)
    fireEvent.click(screen.getByRole('button', { name: 'Preview' }))
    await waitFor(() => expect(container.querySelector('.rb-note__preview img')?.getAttribute('src')).toMatch(/^blob:/))
    expect(await screen.findByText('[image not found]')).toBeTruthy()
    unmount()
    expect(URL.revokeObjectURL).toHaveBeenCalledTimes(1)
  })
})

describe('deleting a note with images', () => {
  it('keeps its images in the trash, and deletes only its own with it', async () => {
    const store = createMemoryStore()
    const v = await store.createVault({ name: 'acme', kind: 'engagement' })
    await store.putNote(createNote({ vaultId: v.id, path: 'Gone.md', body: `${ref(A)} ${ref(B)}` }))
    await store.putNote(createNote({ vaultId: v.id, path: 'Kept.md', body: ref(B) }))
    for (const name of [A, B]) await store.putImage({ vaultId: v.id, name, type: 'image/png', data: PNG })
    render(<Shell store={store} storageKind="indexeddb" />)
    fireEvent.click(await screen.findByRole('treeitem', { name: 'Gone' }))
    fireEvent.click(await screen.findByRole('button', { name: 'Delete note' }))
    fireEvent.click(within(screen.getByRole('group', { name: 'Confirm delete' })).getByRole('button', { name: 'Delete' }))
    await waitFor(async () => expect((await store.listTrash(v.id)).entries).toHaveLength(1))
    expect(await store.listImageNames(v.id)).toEqual([A, B])
    fireEvent.click(screen.getByRole('button', { name: 'Trash' }))
    fireEvent.click(await screen.findByRole('button', { name: 'Delete Gone permanently' }))
    fireEvent.click(within(screen.getByRole('group', { name: 'Confirm permanent delete' })).getByRole('button', { name: 'Delete permanently' }))
    await screen.findByText('Deleted 1 note permanently.')
    expect(await store.listImageNames(v.id)).toEqual([B])
  })
})

describe('images in the report', () => {
  const at = (id, path, body) => ({ id, vaultId: 'v', path, body })
  const engagement = at('e', 'Acme/Engagement.md', '---\ntype: engagement\nclient: Acme\nstart: 2026-12-01\n---\n## Executive summary\nOK.\n')
  const finding = at('f', 'Acme/Findings/SQLi.md', `---\ntype: finding\nseverity: high\n---\n## Description\n${ref(A)}\n`)
  const notes = [engagement, finding]

  it('shows them, and downloads a zip that holds them', async () => {
    const store = createMemoryStore()
    await store.createVault({ id: 'v', name: 'v', kind: 'personal' })
    await store.putImage({ vaultId: 'v', name: A, type: 'image/png', data: PNG })
    const { container } = render(<ReportView engagementNote={engagement} notes={notes} store={store} />)
    // Printing before the evidence is there would leave it out.
    expect(screen.getByRole('button', { name: 'Print / Save as PDF' }).disabled).toBe(true)
    await waitFor(() => expect(container.querySelector('.rb-report img')?.getAttribute('src')).toMatch(/^blob:/))
    expect(screen.getByRole('button', { name: 'Print / Save as PDF' }).disabled).toBe(false)
    let file = null
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function click() { file = this.download })
    fireEvent.click(screen.getByRole('button', { name: 'Download Markdown' }))
    await waitFor(() => expect(file).toMatch(/\.zip$/))
    expect(URL.createObjectURL.mock.calls.at(-1)[0].type).toBe('application/zip')
    expect(screen.queryByText(/could not be found/)).toBeNull()
  })

  it('warns when an image is missing', async () => {
    render(<ReportView engagementNote={engagement} notes={notes} store={createMemoryStore()} />)
    expect(await screen.findByText('1 image could not be found or read')).toBeTruthy()
  })
})
