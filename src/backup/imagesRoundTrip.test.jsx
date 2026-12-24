/* @vitest-environment jsdom */
import React from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, configure, fireEvent, render, screen, waitFor } from '@testing-library/react'
import BackupDialog from './BackupDialog.jsx'
import { buildMarkdownExport, exportEntries } from '../export/markdownExport.js'
import { createMemoryStore } from '../vault/store.js'
import { createNote } from '../vault/note.js'

configure({ asyncUtilTimeout: 5000 })
afterEach(cleanup)

const PASS = 'correct horse battery'
const USED = `img-${'a'.repeat(32)}.png`
const UNUSED = `img-${'b'.repeat(32)}.png`
const GONE = `img-${'c'.repeat(32)}.png`
const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3])
const body = `![x](attachments/${USED})`

async function setup(text = body) {
  const store = createMemoryStore()
  const vault = await store.createVault({ name: 'acme', kind: 'engagement' })
  await store.putNote(createNote({ vaultId: vault.id, path: 'Findings/A.md', body: text }))
  for (const name of [USED, UNUSED]) await store.putImage({ vaultId: vault.id, name, type: 'image/png', data: PNG })
  return { store, vault }
}

function open(mode, ctx, extra = {}) {
  const props = { onClose: vi.fn(), onRestored: vi.fn(), download: vi.fn(), iterations: 100000, ...extra }
  render(<BackupDialog mode={mode} vault={ctx.vault} store={ctx.store} {...props} />)
  return props
}
const fill = (label, value) => fireEvent.change(screen.getByLabelText(label), { target: { value } })

describe('images in backups', () => {
  it('backs up the images notes use, and restores them into a new vault', async () => {
    const ctx = await setup(`${body} ![y](attachments/${GONE})`)
    const { download } = open('backup', ctx)
    fill('Passphrase', PASS)
    fill('Repeat passphrase', PASS)
    fireEvent.click(screen.getByRole('button', { name: 'Encrypt and download' }))
    expect(await screen.findByText('Backed up 1 note and 1 image. 1 image used in notes could not be found or read and was left out.')).toBeTruthy()
    const text = download.mock.calls[0][1]
    cleanup()

    const target = createMemoryStore()
    const { onRestored } = open('restore', { store: target })
    fireEvent.change(screen.getByLabelText('Backup file'), { target: { files: [new File([text], 'x.rootbook')] } })
    fill('Passphrase', PASS)
    fireEvent.click(screen.getByRole('button', { name: 'Restore' }))
    expect(await screen.findByText('Restored 1 note and 1 image.')).toBeTruthy()
    const id = onRestored.mock.calls[0][0]
    expect(await target.listImageNames(id)).toEqual([USED])
    expect([...(await target.getImage(id, USED)).data]).toEqual([...PNG])
    expect((await target.listNotes(id))[0].body).toContain(USED)
  })
})

describe('images in the Markdown export', () => {
  it('points at the attachments folder from any depth and holds the files', () => {
    const notes = [createNote({ vaultId: 'v', path: 'A/B/x.md', body }), createNote({ vaultId: 'v', path: 'y.md', body })]
    const [deep, top] = exportEntries(notes)
    expect(deep.data).toBe(`![x](../../attachments/${USED})`)
    expect(top.data).toBe(body)
    const zip = Buffer.from(buildMarkdownExport(notes, new Date(2026, 11, 24), [{ name: USED, data: PNG }])).toString('latin1')
    expect(zip).toContain(`Rootbook export 2026-12-24/attachments/${USED}`)
    expect(zip).toContain(Buffer.from(PNG).toString('latin1'))
  })
})

describe('Remove unused images', () => {
  it('says how many first, then removes only those', async () => {
    const ctx = await setup()
    open('images', ctx)
    fireEvent.click(screen.getByRole('button', { name: 'Find unused images' }))
    const remove = await screen.findByRole('button', { name: 'Remove 1 image' })
    expect(await ctx.store.listImageNames(ctx.vault.id)).toHaveLength(2)
    fireEvent.click(remove)
    expect(await screen.findByText('Removed 1 image.')).toBeTruthy()
    expect(await ctx.store.listImageNames(ctx.vault.id)).toEqual([USED])
  })

  it('keeps an image that came into use, or arrived, after the count', async () => {
    const ctx = await setup()
    open('images', ctx)
    fireEvent.click(screen.getByRole('button', { name: 'Find unused images' }))
    const remove = await screen.findByRole('button', { name: 'Remove 1 image' })
    await ctx.store.putNote(createNote({ vaultId: ctx.vault.id, path: 'B.md', body: `![](attachments/${UNUSED})` }))
    await ctx.store.putImage({ vaultId: ctx.vault.id, name: GONE, type: 'image/png', data: PNG })
    fireEvent.click(remove)
    expect(await screen.findByText('Removed 0 images.')).toBeTruthy()
    expect(await ctx.store.listImageNames(ctx.vault.id)).toHaveLength(3)
  })

  it('removes nothing while a note cannot be read', async () => {
    const ctx = await setup()
    ctx.store.damagedCount = () => 1
    open('images', ctx)
    fireEvent.click(screen.getByRole('button', { name: 'Find unused images' }))
    expect((await screen.findByRole('alert')).textContent).toMatch(/could not be decrypted/)
    expect(screen.getByRole('button', { name: 'Find unused images' })).toBeTruthy()
  })

  it('says when there is nothing to remove', async () => {
    const ctx = await setup(`${body} attachments/${UNUSED}`)
    open('images', ctx)
    fireEvent.click(screen.getByRole('button', { name: 'Find unused images' }))
    await waitFor(() => expect(screen.getByRole('status').textContent).toBe('No unused images found.'))
  })
})
