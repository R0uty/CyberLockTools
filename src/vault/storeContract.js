import { describe, it, beforeEach, expect } from 'vitest'
import { createNote } from './note.js'

export function runStoreContract(name, makeStore) {
  describe(`${name} VaultStore contract`, () => {
    let store, vault
    beforeEach(async () => { store = await makeStore(); vault = await store.createVault({ name: 'acme', kind: 'engagement' }) })
    it('creates and lists vaults', async () => {
      expect((await store.listVaults()).map(v => v.name)).toEqual(['acme'])
    })
    it('puts, gets and lists notes sorted by path', async () => {
      await store.putNote(createNote({ vaultId: vault.id, path: 'b.md' }))
      const a = await store.putNote(createNote({ vaultId: vault.id, path: 'Findings/a' }))
      expect(a.path).toBe('Findings/a.md')
      expect((await store.getNote(a.id)).path).toBe('Findings/a.md')
      expect((await store.listNotes(vault.id)).map(n => n.path)).toEqual(['b.md', 'Findings/a.md'])
    })
    it('keeps createdAt and bumps updatedAt on update', async () => {
      const n = await store.putNote(createNote({ vaultId: vault.id, path: 'x.md', body: '1' }))
      await new Promise(r => setTimeout(r, 5))
      const u = await store.putNote({ ...n, body: '2' })
      expect(u.createdAt).toBe(n.createdAt)
      expect(u.updatedAt > n.updatedAt).toBe(true)
    })
    it('rejects a duplicate path in the same vault', async () => {
      await store.putNote(createNote({ vaultId: vault.id, path: 'x.md' }))
      await expect(store.putNote(createNote({ vaultId: vault.id, path: 'x.md' }))).rejects.toMatchObject({ code: 'PATH_TAKEN' })
    })
    it('allows the same path in another vault', async () => {
      const other = await store.createVault({ name: 'ctf', kind: 'ctf' })
      await store.putNote(createNote({ vaultId: vault.id, path: 'x.md' }))
      await expect(store.putNote(createNote({ vaultId: other.id, path: 'x.md' }))).resolves.toBeTruthy()
    })
    it('deletes notes', async () => {
      const n = await store.putNote(createNote({ vaultId: vault.id, path: 'x.md' }))
      await store.deleteNote(n.id)
      expect(await store.getNote(n.id)).toBeNull()
    })
    it('returns copies', async () => {
      const put = await store.putNote(createNote({ vaultId: vault.id, path: 'x.md', body: 'orig' }))
      put.body = 'mutated-put'
      expect((await store.getNote(put.id)).body).toBe('orig')
      const got = await store.getNote(put.id)
      got.body = 'mutated-get'
      expect((await store.getNote(put.id)).body).toBe('orig')
      const listed = await store.listNotes(vault.id)
      listed[0].body = 'mutated-list'
      expect((await store.getNote(put.id)).body).toBe('orig')
      const vaults = await store.listVaults()
      vaults[0].name = 'mutated'
      expect((await store.listVaults())[0].name).toBe('acme')
      await store.setMeta('m', { v: 1 })
      const meta = await store.getMeta('m')
      meta.v = 2
      expect(await store.getMeta('m')).toEqual({ v: 1 })
    })
    it('stores meta values', async () => {
      await store.setMeta('migration', { v: 1 })
      expect(await store.getMeta('migration')).toEqual({ v: 1 })
      expect(await store.getMeta('missing')).toBeUndefined()
    })
  })
}
