import { describe, expect, it } from 'vitest'
import { IDBFactory } from 'fake-indexeddb'
import { createIndexedDbStore, openVaultStore } from './indexedDbStore.js'
import { createNote } from './note.js'
import { disableLock, findDamaged, prepareLock, removeDamaged } from './lockLifecycle.js'

const PW = 'correct horse battery staple'
const NAME = `img-${'b'.repeat(32)}.png`
const MARK = 'TOP-SECRET-PIXELS'
const DATA = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, ...new TextEncoder().encode(MARK)])

const request = (req) => new Promise((resolve, reject) => {
  req.onsuccess = () => resolve(req.result)
  req.onerror = () => reject(req.error)
})
const rawImages = (db) => request(db.transaction('images').objectStore('images').getAll())
const rawPut = (db, name, rec) => request(db.transaction(name, 'readwrite').objectStore(name).put(rec))
// Every byte array and string of a record, as one Latin-1 text.
const flat = (rec) => Object.values(rec).map((v) => (ArrayBuffer.isView(v) ? Buffer.from(v).toString('latin1') : String(v))).join('\n')

async function plainStore() {
  const options = { dbName: `i-${crypto.randomUUID()}`, indexedDB: new IDBFactory() }
  const store = await createIndexedDbStore(options)
  const vault = await store.createVault({ name: 'Client', kind: 'engagement' })
  await store.putNote(createNote({ vaultId: vault.id, path: 'a.md', body: 'text' }))
  await store.putImage({ vaultId: vault.id, name: NAME, type: 'image/png', data: DATA })
  return { options, store, vault }
}

async function lockedStore() {
  const ctx = await plainStore()
  await (await prepareLock(ctx.store, PW, { iterations: 1000 })).commit()
  const locked = await (await openVaultStore(ctx.options)).unlock(PW, 'passphrase')
  return { ...ctx, plain: ctx.store, store: locked }
}

describe('images under the vault lock', () => {
  it('leaves no readable image bytes or type once the lock is on, and opens them unlocked', async () => {
    const { store, vault } = await lockedStore()
    const [rec] = await rawImages(store._db)
    expect(flat(rec)).not.toContain(MARK)
    expect(flat(rec)).not.toContain('PNG')
    expect(flat(rec)).not.toContain('image/png')
    const image = await store.getImage(vault.id, NAME)
    expect(image.type).toBe('image/png')
    expect([...image.data]).toEqual([...DATA])
  })

  it('seals an image added while the lock is on', async () => {
    const { store, vault } = await lockedStore()
    const name = `img-${'c'.repeat(32)}.png`
    await store.putImage({ vaultId: vault.id, name, type: 'image/png', data: DATA })
    for (const rec of await rawImages(store._db)) expect(flat(rec)).not.toContain(MARK)
    expect([...(await store.getImage(vault.id, name)).data]).toEqual([...DATA])
  })

  it('refuses an image from a tab that still thinks the lock is off', async () => {
    const { plain, vault } = await lockedStore()
    const image = { vaultId: vault.id, name: `img-${'d'.repeat(32)}.png`, type: 'image/png', data: DATA }
    await expect(plain.putImage(image)).rejects.toMatchObject({ code: 'LOCKED_ELSEWHERE' })
    await expect(plain.deleteImages(vault.id, [NAME])).rejects.toMatchObject({ code: 'LOCKED_ELSEWHERE' })
    expect(await rawImages(plain._db)).toHaveLength(1)
  })

  it('stops turning on when an image is added meanwhile, leaving everything plain', async () => {
    const { store, vault } = await plainStore()
    const { commit } = await prepareLock(store, PW, { iterations: 1000 })
    const late = { vaultId: vault.id, name: `img-${'e'.repeat(32)}.png`, type: 'image/png', data: DATA }
    await expect(commit({ beforeWrite: () => store.putImage(late) })).rejects.toMatchObject({ code: 'DATA_CHANGED' })
    expect(await store.listImageNames(vault.id)).toHaveLength(2)
    expect([...(await store.getImage(vault.id, NAME)).data]).toEqual([...DATA])
  })

  it('turns off with the images plain again', async () => {
    const { store, vault, options } = await lockedStore()
    await disableLock(store, PW)
    const plain = await openVaultStore(options)
    expect([...(await plain.getImage(vault.id, NAME)).data]).toEqual([...DATA])
  })

  it('will not open an image moved to another vault or name', async () => {
    const { store, vault } = await lockedStore()
    const [rec] = await rawImages(store._db)
    await rawPut(store._db, 'images', { ...rec, vaultId: 'other' })
    await expect(store.getImage('other', NAME)).rejects.toMatchObject({ code: 'LOCK_DAMAGED' })
    expect(await store.getImage(vault.id, NAME)).toBeTruthy()
  })

  it('finds and removes a damaged image, so the lock can be turned off', async () => {
    const { store, vault } = await lockedStore()
    const [rec] = await rawImages(store._db)
    await rawPut(store._db, 'images', { ...rec, blob: rec.blob.slice(1) })
    await expect(disableLock(store, PW)).rejects.toMatchObject({ code: 'RECORDS_DAMAGED' })
    expect((await findDamaged(store)).images).toEqual([{ vaultId: vault.id, name: NAME }])
    expect(await removeDamaged(store)).toEqual({ notes: 0, images: 1, kept: 0, vaults: 0, recovered: 0 })
    await disableLock(store, PW)
  })

  it('deletes the images of a damaged vault that is removed', async () => {
    const { store, vault } = await lockedStore()
    const note = (await store.listNotes(vault.id))[0]
    await store.deleteNote(note.id)
    await store.deleteFromTrash((await store.listTrash(vault.id)).entries.map((e) => e.id))
    await rawPut(store._db, 'vaults', { id: vault.id, iv: 'AAAA', blob: 'AAAA' })
    expect(await removeDamaged(store)).toMatchObject({ vaults: 1 })
    expect(await rawImages(store._db)).toEqual([])
  })
})
