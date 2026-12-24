import { describe, expect, it } from 'vitest'
import { createMemoryStore } from './store.js'
import { createNote } from './note.js'
import { daysLeft, numberedPath } from './kept.js'
import { allTexts, deleteForever, expireKept } from './trash.js'

const DAY = 24 * 60 * 60 * 1000
const img = (c) => `img-${c.repeat(32)}.png`
const ref = (c) => `![x](attachments/${img(c)})`

async function setup() {
  let time = Date.now()
  const store = createMemoryStore({ now: () => time })
  const vault = await store.createVault({ name: 'v', kind: 'personal' })
  for (const c of ['a', 'b', 'c']) {
    await store.putImage({ vaultId: vault.id, name: img(c), type: 'image/png', data: new Uint8Array(3) })
  }
  const add = (path, body) => store.putNote(createNote({ vaultId: vault.id, path, body }))
  const trash = async () => (await store.listTrash(vault.id)).entries
  const images = async () => (await store.listImageNames(vault.id)).sort()
  return { store, vault, add, trash, images, now: () => time, wait: (ms) => { time += ms } }
}

describe('deleteForever', () => {
  it('takes the images nothing else uses', async () => {
    const { store, vault, add, trash, images } = await setup()
    const gone = await add('gone.md', ref('a') + ref('b') + ref('c'))
    const other = await add('other.md', ref('b'))
    await store.deleteNote(gone.id)
    await store.deleteNote(other.id)
    expect(await images()).toHaveLength(3)
    const entry = (await trash()).find((e) => e.noteId === gone.id)
    // b: still used in the trash. c: only in unsaved text.
    await deleteForever(store, vault.id, [entry], { texts: [ref('c')] })
    expect(await images()).toEqual([img('b'), img('c')])
    expect(await trash()).toHaveLength(1)
  })

  it('keeps every image when something cannot be read', async () => {
    const { store, vault, add, trash, images } = await setup()
    const note = await add('gone.md', ref('a'))
    await store.deleteNote(note.id)
    const unreadable = { ...store, listTrash: async (id) => ({ ...(await store.listTrash(id)), unreadable: 1 }) }
    await deleteForever(unreadable, vault.id, await trash())
    expect(await images()).toHaveLength(3)
    expect(await allTexts({ ...store, damagedCount: () => 1 }, vault.id)).toBeNull()
  })
})

describe('expireKept', () => {
  it('removes only what is past 30 days, with its images', async () => {
    const { store, add, trash, images, now, wait } = await setup()
    const old = await add('old.md', ref('a'))
    await store.deleteNote(old.id)
    wait(20 * DAY)
    const recent = await add('recent.md', ref('b'))
    await store.deleteNote(recent.id)
    wait(11 * DAY)
    await expireKept(store, { now: now() })
    expect((await trash()).map((e) => e.note.path)).toEqual(['recent.md'])
    expect(await images()).toEqual([img('b'), img('c')])
  })
})

it('counts days left and numbers paths', () => {
  const at = '2026-12-01T00:00:00.000Z'
  expect(daysLeft(at, Date.parse(at))).toBe(30)
  expect(daysLeft(at, Date.parse(at) + 29.5 * DAY)).toBe(1)
  expect(daysLeft(at, Date.parse(at) + 40 * DAY)).toBe(0)
  expect([1, 2].map((n) => numberedPath('F/a.md', n))).toEqual(['F/a.md', 'F/a 2.md'])
})
