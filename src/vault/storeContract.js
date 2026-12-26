import { describe, it, beforeEach, expect } from 'vitest'
import { createNote } from './note.js'

export function runStoreContract(name, makeStore) {
  describe(`${name} VaultStore contract`, () => {
    let store, vault
    // The clock kept entries are timed by.
    let time
    const MINUTE = 60 * 1000
    beforeEach(async () => { time = Date.now(); store = await makeStore({ now: () => time }); vault = await store.createVault({ name: 'acme', kind: 'engagement' }) })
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
    describe('images', () => {
      const name = `img-${'a'.repeat(32)}.png`
      const image = (vaultId, fill = 7) => ({ vaultId, name, type: 'image/png', data: new Uint8Array(50).fill(fill) })
      it('stores, reads and lists images by vault', async () => {
        const other = await store.createVault({ name: 'ctf', kind: 'ctf' })
        await store.putImage(image(vault.id))
        await store.putImage(image(other.id, 9))
        const got = await store.getImage(vault.id, name)
        expect(got).toMatchObject({ vaultId: vault.id, name, type: 'image/png' })
        expect([...got.data]).toEqual(Array(50).fill(7))
        expect((await store.getImage(other.id, name)).data[0]).toBe(9)
        expect(await store.listImageNames(vault.id)).toEqual([name])
        expect(await store.getImage(vault.id, 'missing')).toBeNull()
      })
      it('never replaces a stored image', async () => {
        await store.putImage(image(vault.id))
        await expect(store.putImage(image(vault.id, 1))).rejects.toBeTruthy()
        expect((await store.getImage(vault.id, name)).data[0]).toBe(7)
      })
      it('deletes images of one vault only', async () => {
        const other = await store.createVault({ name: 'ctf', kind: 'ctf' })
        await store.putImage(image(vault.id))
        await store.putImage(image(other.id))
        await store.deleteImages(vault.id, [])
        await store.deleteImages(vault.id, [name, 'missing'])
        expect(await store.listImageNames(vault.id)).toEqual([])
        expect(await store.listImageNames(other.id)).toEqual([name])
      })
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
    describe('trash', () => {
      const add = (path, body = 'text') => store.putNote(createNote({ vaultId: vault.id, path, body }))
      const trash = async () => (await store.listTrash(vault.id)).entries

      it('holds a deleted note, newest first, per vault', async () => {
        const other = await store.createVault({ name: 'ctf', kind: 'ctf' })
        const a = await add('a.md', 'A')
        const b = await add('b.md', 'B')
        await store.deleteNote(a.id)
        time += MINUTE
        await store.deleteNote(b.id)
        await store.deleteNote('missing')
        expect((await trash()).map((e) => e.note.body)).toEqual(['B', 'A'])
        expect(await store.listNotes(vault.id)).toEqual([])
        expect((await store.listTrash(other.id)).entries).toEqual([])
      })
      it('restores a note with its id, dates and history, and takes further saves', async () => {
        const a = await add('F/a.md', 'one')
        const two = await store.putNote({ ...a, body: 'two' }, { keepVersion: true })
        await store.deleteNote(a.id)
        const back = await store.restoreNote((await trash())[0].id)
        expect(back).toMatchObject({ id: a.id, path: 'F/a.md', body: 'two', createdAt: a.createdAt, rev: two.rev + 1 })
        expect(await store.getNote(a.id)).toEqual(back)
        expect(await trash()).toEqual([])
        expect((await store.listVersions(a.id)).entries.map((e) => e.note.body)).toEqual(['one'])
        await store.putNote({ ...back, body: 'three' })
        expect((await store.getNote(a.id)).body).toBe('three')
        await expect(store.putNote({ ...two, body: 'stale tab' })).rejects.toMatchObject({ code: 'CONFLICT' })
      })
      it('numbers a restored note whose path is taken, and loses nothing', async () => {
        const a = await add('a.md', 'old')
        await store.deleteNote(a.id)
        await add('a.md', 'new')
        await add('a 2.md', 'also new')
        const back = await store.restoreNote((await trash())[0].id)
        expect(back.path).toBe('a 3.md')
        expect((await store.listNotes(vault.id)).map((n) => n.body).sort()).toEqual(['also new', 'new', 'old'])
        expect(await trash()).toEqual([])
      })
      it('restores an entry once', async () => {
        const a = await add('a.md')
        await store.deleteNote(a.id)
        const [entry] = await trash()
        await store.restoreNote(entry.id)
        expect(await store.restoreNote(entry.id)).toBeNull()
        expect(await store.listNotes(vault.id)).toHaveLength(1)
      })
      it('deletes for good with the versions of that note only', async () => {
        const a = await add('a.md', 'a1')
        const b = await add('b.md', 'b1')
        await store.putNote({ ...a, body: 'a2' }, { keepVersion: true })
        await store.putNote({ ...b, body: 'b2' }, { keepVersion: true })
        await store.deleteNote(a.id)
        await store.deleteFromTrash([(await trash())[0].id, 'missing'])
        expect(await trash()).toEqual([])
        expect((await store.listVersions(a.id)).entries).toEqual([])
        expect((await store.listVersions(b.id)).entries).toHaveLength(1)
      })
    })
    describe('renaming and deleting a vault', () => {
      const image = { name: `img-${'c'.repeat(32)}.png`, type: 'image/png', data: new Uint8Array([1, 2, 3]) }
      const fill = async (vaultId) => {
        const gone = await store.putNote(createNote({ vaultId, path: 'gone.md', body: 'x' }))
        await store.deleteNote(gone.id)
        const first = await store.putNote(createNote({ vaultId, path: 'a.md', body: '1' }))
        const note = await store.putNote({ ...first, body: '2' }, { keepVersion: true })
        await store.putImage({ vaultId, ...image })
        await store.setMeta(`backup:${vaultId}`, { at: 'then' })
        return note
      }

      it('renames, keeping everything else', async () => {
        const note = await fill(vault.id)
        expect(await store.renameVault(vault.id, 'Acme Ltd')).toEqual({ ...vault, name: 'Acme Ltd' })
        expect(await store.listVaults()).toEqual([{ ...vault, name: 'Acme Ltd' }])
        expect((await store.listNotes(vault.id)).map((n) => n.id)).toEqual([note.id])
        await expect(store.renameVault('nope', 'x')).rejects.toMatchObject({ code: 'VAULT_GONE' })
        expect(await store.listVaults()).toHaveLength(1)
      })

      it('deletes all a vault holds, and nothing of another', async () => {
        const other = await store.createVault({ name: 'other', kind: 'personal' })
        const [mine, theirs] = [await fill(vault.id), await fill(other.id)]
        await store.deleteVault(vault.id)
        const left = async (v, n) => [
          (await store.listNotes(v.id)).length, (await store.listTrash(v.id)).entries.length,
          (await store.listVersions(n.id)).entries.length, (await store.listImageNames(v.id)).length,
          (await store.getMeta(`backup:${v.id}`)) !== undefined,
        ]
        expect(await left(vault, mine)).toEqual([0, 0, 0, 0, false])
        expect(await left(other, theirs)).toEqual([1, 1, 1, 1, true])
        expect((await store.listVaults()).map((v) => v.id)).toEqual([other.id])
      })

      it('refuses late writes to a deleted vault', async () => {
        const note = await fill(vault.id)
        await store.deleteVault(vault.id)
        await expect(store.putNote(createNote({ vaultId: vault.id, path: 'new.md' }))).rejects.toMatchObject({ code: 'VAULT_GONE' })
        await expect(store.putNote({ ...note, body: 'late' })).rejects.toThrow()
        await expect(store.putImage({ vaultId: vault.id, ...image })).rejects.toMatchObject({ code: 'VAULT_GONE' })
        expect(await store.listNotes(vault.id)).toEqual([])
        expect(await store.listImageNames(vault.id)).toEqual([])
      })
    })
    describe('versions', () => {
      const bodies = async (id) => (await store.listVersions(id)).entries.map((e) => e.note.body)
      let note
      const save = async (body, options) => { note = await store.putNote({ ...note, body }, options) }
      beforeEach(async () => { note = await store.putNote(createNote({ vaultId: vault.id, path: 'x.md', body: 'start' })); time = Date.now() + 1 })

      it('keeps the replaced text at most every 10 minutes', async () => {
        await save('start 1')
        expect(await bodies(note.id)).toEqual([])
        time += 11 * MINUTE
        await save('start 2')
        await save('start 3')
        expect(await bodies(note.id)).toEqual(['start 1'])
        time += 11 * MINUTE
        await save('start 4')
        expect(await bodies(note.id)).toEqual(['start 3', 'start 1'])
      })
      it('keeps text at once when a save removes a lot, even for as much new text', async () => {
        const long = 'a'.repeat(300)
        await save(long)
        await save('b'.repeat(300))
        expect(await bodies(note.id)).toEqual([long])
        await save('b'.repeat(250))
        expect(await bodies(note.id)).toEqual([long])
      })
      it('keeps nothing for a rename or an empty note', async () => {
        time += 11 * MINUTE
        note = await store.putNote({ ...note, path: 'y.md' })
        expect(await bodies(note.id)).toEqual([])
        await save('')
        time += 11 * MINUTE
        await save('again')
        expect(await bodies(note.id)).toEqual(['start'])
      })
      it('keeps nothing for a save that is refused', async () => {
        await store.putNote(createNote({ vaultId: vault.id, path: 'taken.md' }))
        await expect(store.putNote({ ...note, body: 'x', path: 'taken.md' }, { keepVersion: true })).rejects.toMatchObject({ code: 'PATH_TAKEN' })
        await expect(store.putNote({ ...note, body: 'x', rev: 9 }, { keepVersion: true })).rejects.toMatchObject({ code: 'CONFLICT' })
        expect(await bodies(note.id)).toEqual([])
      })
      it('holds the newest 50, and none past 30 days', async () => {
        for (let i = 0; i < 53; i += 1) {
          time += 1
          await save(`v${i}`, { keepVersion: true })
        }
        const kept = await bodies(note.id)
        expect(kept).toHaveLength(50)
        expect([kept[0], kept.at(-1)]).toEqual(['v51', 'v2'])
        time += 31 * 24 * 60 * MINUTE
        await save('much later')
        expect(await bodies(note.id)).toEqual(['v52'])
      })
      it('expires and clears', async () => {
        await save('one', { keepVersion: true })
        await store.expireVersions(new Date(time).toISOString())
        expect(await bodies(note.id)).toEqual(['start'])
        await store.expireVersions(new Date(time + 1).toISOString())
        expect(await bodies(note.id)).toEqual([])
        await save('two', { keepVersion: true })
        await store.clearVersions(note.id)
        expect(await bodies(note.id)).toEqual([])
      })
    })
  })
}
