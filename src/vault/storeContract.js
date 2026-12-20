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
    describe('revisions', () => {
      it('stores a new note at rev 1 and bumps it on each save', async () => {
        const n = await store.putNote(createNote({ vaultId: vault.id, path: 'x.md', body: '1' }))
        expect(n.rev).toBe(1)
        const u = await store.putNote({ ...n, body: '2' })
        expect(u.rev).toBe(2)
        expect((await store.getNote(n.id)).rev).toBe(2)
        expect((await store.listNotes(vault.id))[0].rev).toBe(2)
      })
      it('rejects a save based on an old revision and keeps the stored note', async () => {
        const n = await store.putNote(createNote({ vaultId: vault.id, path: 'x.md', body: 'first' }))
        await store.putNote({ ...n, body: 'other tab' })
        await expect(store.putNote({ ...n, body: 'stale' })).rejects.toMatchObject({
          code: 'CONFLICT',
          message: 'This note was changed in another tab.',
        })
        const stored = await store.getNote(n.id)
        expect(stored.body).toBe('other tab')
        expect(stored.rev).toBe(2)
      })
      it('rejects a save of a note deleted since it was loaded', async () => {
        const n = await store.putNote(createNote({ vaultId: vault.id, path: 'x.md' }))
        await store.deleteNote(n.id)
        await expect(store.putNote({ ...n, body: 'late' })).rejects.toMatchObject({ code: 'CONFLICT' })
        expect(await store.getNote(n.id)).toBeNull()
      })
      it('treats a missing rev as 0', async () => {
        const n = await store.putNote(createNote({ vaultId: vault.id, path: 'x.md' }))
        const { rev: _rev, ...noRev } = n
        await expect(store.putNote({ ...noRev, body: 'stale' })).rejects.toMatchObject({ code: 'CONFLICT' })
      })
      it('checks the revision before the path', async () => {
        const a = await store.putNote(createNote({ vaultId: vault.id, path: 'a.md' }))
        await store.putNote(createNote({ vaultId: vault.id, path: 'b.md' }))
        await store.putNote({ ...a, body: 'newer' })
        await expect(store.putNote({ ...a, path: 'b.md' })).rejects.toMatchObject({ code: 'CONFLICT' })
      })
    })
  })
}
