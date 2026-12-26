// The app's server store against the real server: HTTP, SQLite and all.
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createServer } from 'node:http'
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createHandler } from './server.js'
import { backUpIfDue, dueDay, listBackups } from './backups.js'
import { openNotesDb } from './notesDb.js'
import { setPassword } from './password.js'
import { createServerStore } from '../src/vault/serverStore.js'
import { runStoreContract } from '../src/vault/storeContract.js'
import { createNote } from '../src/vault/note.js'

const PASSWORD = 'correct horse battery'
const QUICK = { N: 1024, r: 8, p: 1 }
const root = mkdtempSync(join(tmpdir(), 'rb-notes-'))
const dist = join(root, 'dist')
mkdirSync(dist)
writeFileSync(join(dist, 'index.html'), `<html><head><meta http-equiv="Content-Security-Policy" content="default-src 'self'" /></head></html>`)
let made = 0
const open = []

async function serve({ file = join(root, `${(made += 1)}.db`), password = PASSWORD, firstVault = false, now, log } = {}) {
  const db = openNotesDb(file, { firstVault, now })
  if (password) await setPassword(db, password, QUICK)
  const server = createServer(createHandler(dist, db, { now, log }))
  await new Promise((resolve) => { server.listen(0, '127.0.0.1', resolve) })
  const stop = () => {
    server.closeAllConnections()
    server.close()
    try { db.close() } catch { /* closed already */ }
  }
  open.push(stop)
  return { db, file, base: `http://127.0.0.1:${server.address().port}`, port: server.address().port, stop }
}
const memoryKey = () => {
  let key = ''
  return { read: () => key, write: (next) => { key = next }, clear: () => { key = '' } }
}
async function device(base, options = {}) {
  const key = memoryKey()
  const store = createServerStore({ base, key, pollMs: 20, ...options })
  await store.signIn(PASSWORD)
  return Object.assign(store, { key })
}

afterEach(() => { for (const stop of open.splice(0)) stop() })
afterAll(() => rmSync(root, { recursive: true, force: true }))

runStoreContract('home server', async ({ now }) => {
  const { db, base } = await serve({ now })
  const store = await device(base)
  // The contract's clock jumps by a month, which would sign the device out.
  db.useSession = () => true
  return store
})

const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 255])

describe('saving over a network', () => {
  let server, vault, store
  // Makes the next reply of `store` get lost, after the server did its work.
  let lose = false
  beforeEach(async () => {
    lose = false
    server = await serve()
    store = await device(server.base, {
      fetch: async (...args) => {
        const res = await fetch(...args)
        // 'second': this reply arrives, the one after it does not.
        if (lose === 'second') {
          lose = true
          return res
        }
        if (!lose) return res
        await res.text()
        throw new TypeError('network error')
      },
    })
    vault = await store.createVault({ name: 'acme', kind: 'engagement' })
  })

  it('takes a save whose reply was lost as saved, but not over another device’s', async () => {
    const note = await store.putNote(createNote({ vaultId: vault.id, path: 'a.md', body: '1' }))
    lose = true
    await expect(store.putNote({ ...note, body: '2' })).rejects.toMatchObject({ code: 'OFFLINE' })
    lose = false
    const again = await store.putNote({ ...note, body: '2' })
    expect(again).toMatchObject({ body: '2', rev: 2 })
    await expect(store.putNote({ ...note, body: '3' })).rejects.toMatchObject({ code: 'CONFLICT' })
    const other = await device(server.base)
    await other.putNote({ ...again, body: 'other' })
    await expect(store.putNote({ ...note, body: '2' })).rejects.toMatchObject({ code: 'CONFLICT' })
  })

  it('saves newer text after a lost reply, also when replies keep getting lost', async () => {
    const note = await store.putNote(createNote({ vaultId: vault.id, path: 'a.md', body: '1' }))
    lose = true
    for (const body of ['2', '2 3']) await expect(store.putNote({ ...note, body })).rejects.toMatchObject({ code: 'OFFLINE' })
    lose = 'second'
    await expect(store.putNote({ ...note, body: '2 3 4' })).rejects.toMatchObject({ code: 'OFFLINE' })
    lose = false
    expect(await store.putNote({ ...note, body: '2 3 4 5' })).toMatchObject({ body: '2 3 4 5' })
    expect(await store.listNotes(vault.id)).toHaveLength(1)
  })

  it('still finds a conflict when another device saved after the lost reply', async () => {
    const note = await store.putNote(createNote({ vaultId: vault.id, path: 'a.md', body: '1' }))
    lose = true
    await expect(store.putNote({ ...note, body: '2' })).rejects.toMatchObject({ code: 'OFFLINE' })
    lose = false
    const other = await device(server.base)
    await other.putNote({ ...(await other.getNote(note.id)), body: 'other' })
    await expect(store.putNote({ ...note, body: '2 3' })).rejects.toMatchObject({ code: 'CONFLICT' })
    expect((await store.getNote(note.id)).body).toBe('other')
  })

  it('takes an image or a vault sent twice once', async () => {
    const image = { vaultId: vault.id, name: 'img-1.png', type: 'image/png', data: png }
    lose = true
    await expect(store.putImage(image)).rejects.toMatchObject({ code: 'OFFLINE' })
    await expect(store.createVault({ id: 'v2', name: 'two', kind: 'personal' })).rejects.toMatchObject({ code: 'OFFLINE' })
    lose = false
    await store.putImage(image)
    await store.createVault({ id: 'v2', name: 'two', kind: 'personal' })
    expect((await store.getImage(vault.id, 'img-1.png')).data).toEqual(png)
    expect(await store.listVaults()).toHaveLength(2)
    await expect(store.putImage({ ...image, data: png.slice(1) })).rejects.toThrow('already stored')
  })

  it('sees what another device changed, and not its own saves', async () => {
    const other = await device(server.base)
    await store.listVaults()
    await store.listNotes(vault.id)
    const onVault = vi.fn(() => { store.listNotes(vault.id) })
    const onVaults = vi.fn(() => { store.listVaults() })
    const stop = store.watch({ onVault, onVaults })
    let mine = await store.putNote(createNote({ vaultId: vault.id, path: 'mine.md' }))
    for (let i = 0; i < 3; i += 1) mine = await store.putNote({ ...mine, body: `${i}` })
    await new Promise((resolve) => { setTimeout(resolve, 100) })
    expect(onVault).not.toHaveBeenCalled()
    await other.putNote(createNote({ vaultId: vault.id, path: 'theirs.md' }))
    await vi.waitFor(() => expect(onVault).toHaveBeenCalledWith(vault.id))
    expect(onVaults).not.toHaveBeenCalled()
    await other.renameVault(vault.id, 'renamed')
    await vi.waitFor(() => expect(onVaults).toHaveBeenCalled())
    stop()
  })

  it('reads again after signing back in, when the first read was refused', async () => {
    await store.signOut()
    await expect(store.listVaults()).rejects.toMatchObject({ code: 'SIGNED_OUT' })
    const onVaults = vi.fn(() => { store.listVaults() })
    const stop = store.watch({ onVaults })
    await store.signIn(PASSWORD)
    await vi.waitFor(() => expect(onVaults).toHaveBeenCalled())
    stop()
  })

  it('says when the server is away, and carries on when it is back with every note', async () => {
    const states = []
    store.onStatus((status) => states.push(status))
    const note = await store.putNote(createNote({ vaultId: vault.id, path: 'a.md', body: '1' }))
    server.stop()
    await expect(store.putNote({ ...note, body: '2' })).rejects.toMatchObject({ code: 'OFFLINE' })
    const back = await serve({ file: server.file, password: null })
    const later = createServerStore({ base: back.base, key: store.key })
    expect(await later.putNote({ ...note, body: '2' })).toMatchObject({ body: '2', rev: 2 })
    expect(states).toEqual(['ok', 'offline'])
  })
})

describe('the password', () => {
  const post = (base, path, body, headers = {}) => fetch(`${base}/api/${path}`, {
    method: 'POST', headers: { 'Content-Type': 'application/json', ...headers }, body: JSON.stringify(body),
  })

  it('is needed for everything', async () => {
    const { base } = await serve()
    for (const name of ['listVaults', 'listNotes', 'putNote', 'getImage', 'changes', 'deleteVault', 'nothing']) {
      expect((await post(base, `store/${name}`, [])).status, name).toBe(401)
      expect((await post(base, `store/${name}`, [], { Authorization: 'Bearer guess' })).status, name).toBe(401)
    }
    const signedIn = await device(base)
    const auth = { Authorization: `Bearer ${signedIn.key.read()}` }
    expect((await post(base, 'store/constructor', [], auth)).status).toBe(400)
    expect((await post(base, 'store/putNote', [{}], auth)).status).toBe(400)
    expect((await post(base, 'sign-in', { password: 'x'.repeat(9000) })).status).toBe(413)
    expect((await fetch(`${base}/api/sign-in`, { method: 'POST', body: JSON.stringify({ password: PASSWORD }) })).status).toBe(400)
  })

  it('is offered only once it was set on the server', async () => {
    const { db, base } = await serve({ password: null })
    const page = async () => (await fetch(base)).text()
    expect(await page()).not.toContain('rootbook-server')
    expect((await post(base, 'sign-in', { password: PASSWORD })).status).toBe(409)
    await expect(setPassword(db, 'too short', QUICK)).rejects.toThrow('12')
    await setPassword(db, PASSWORD, QUICK)
    expect(await page()).toContain('<meta name="rootbook-server" content="notes" />')
  })

  it('slows guessing down, for that address, and never reaches the log', async () => {
    let time = Date.now()
    const log = vi.fn()
    const { base, db, file } = await serve({ now: () => time, log })
    const attempt = async (password) => (await post(base, 'sign-in', { password })).status
    for (let i = 0; i < 5; i += 1) expect(await attempt('wrong password')).toBe(403)
    expect(await attempt(PASSWORD)).toBe(429)
    time += 1100
    expect(await attempt('wrong password')).toBe(403)
    time += 1100
    expect(await attempt(PASSWORD)).toBe(429)
    time += 1000
    const reply = await post(base, 'sign-in', { password: PASSWORD })
    const { key } = await reply.json()
    db.close()
    expect((await post(base, 'store/listVaults', [], { Authorization: `Bearer ${key}` })).status).toBe(500)
    expect(log).toHaveBeenCalled()
    expect(JSON.stringify(log.mock.calls)).not.toMatch(new RegExp(`${PASSWORD}|${key}`))
    const stored = readFileSync(file, 'latin1')
    expect(stored).not.toContain(key)
    expect(stored).not.toContain(PASSWORD)
  })

  it('signs out: by hand, after 30 days unused, and when it changes', async () => {
    let time = Date.now()
    const { base, db } = await serve({ now: () => time })
    const DAY = 24 * 60 * 60 * 1000
    const [a, b, c] = [await device(base), await device(base), await device(base)]
    const states = []
    b.onStatus((status) => states.push(status))
    await a.signOut()
    expect(a.key.read()).toBe('')
    await expect(a.listVaults()).rejects.toMatchObject({ code: 'SIGNED_OUT' })
    time += 20 * DAY
    await b.listVaults()
    time += 20 * DAY
    await b.listVaults()
    await expect(c.listVaults()).rejects.toMatchObject({ code: 'SIGNED_OUT' })
    await setPassword(db, 'another long password', QUICK)
    await expect(b.listVaults()).rejects.toMatchObject({ code: 'SIGNED_OUT' })
    expect(states).toEqual(['ok', 'signed-out'])
    await expect(b.signIn(PASSWORD)).rejects.toMatchObject({ code: 'WRONG_PASSWORD' })
    await b.signIn('another long password')
    await b.listVaults()
  })
})

describe('the database', () => {
  it('starts with one vault, however many devices come, and never ends up with none', async () => {
    const { base } = await serve({ firstVault: true })
    const [a, b] = await Promise.all([device(base), device(base)])
    const [first] = await a.listVaults()
    expect((await b.listVaults()).map((v) => v.name)).toEqual(['My vault'])
    expect((await a.listNotes(first.id))[0]).toMatchObject({ path: 'Welcome.md', rev: 1 })
    await a.deleteVault(first.id)
    const left = await b.listVaults()
    expect(left).toHaveLength(1)
    expect(left[0].id).not.toBe(first.id)
  })

  it('refuses notes written by a newer version', async () => {
    const { db, file } = await serve()
    db.close()
    const { DatabaseSync } = await import('node:sqlite')
    const raw = new DatabaseSync(file)
    raw.exec('PRAGMA user_version = 99')
    raw.close()
    expect(() => openNotesDb(file)).toThrow('newer')
  })

  it('makes a nightly copy while notes are saved, keeps 14, and it can be put back', async () => {
    const { db, base } = await serve()
    const store = await device(base)
    const vault = await store.createVault({ name: 'acme', kind: 'personal' })
    let note = await store.putNote(createNote({ vaultId: vault.id, path: 'a.md', body: 'x'.repeat(200000) }))
    await store.putImage({ vaultId: vault.id, name: 'img-1.png', type: 'image/png', data: png })
    const folder = join(root, 'backups')
    const night = Date.parse('2026-12-01T03:00:00Z')
    expect(dueDay(night - 1)).toBe('2026-11-30')
    const making = backUpIfDue(db, folder, night)
    note = await store.putNote({ ...note, body: `${note.body}!` })
    expect(await making).toBe('notes-2026-12-01.db')
    expect(await backUpIfDue(db, folder, night + 60 * 60 * 1000)).toBeNull()
    for (let day = 1; day <= 15; day += 1) await backUpIfDue(db, folder, night + day * 24 * 60 * 60 * 1000)
    const names = listBackups(folder)
    expect([names.length, names[0], names.at(-1)]).toEqual([14, 'notes-2026-12-03.db', 'notes-2026-12-16.db'])

    await store.deleteVault(vault.id)
    const file = join(root, 'restored.db')
    copyFileSync(join(folder, names.at(-1)), file)
    const back = await serve({ file, password: null })
    const restored = createServerStore({ base: back.base, key: store.key })
    expect((await restored.getNote(note.id)).body).toBe(note.body)
    expect((await restored.getImage(vault.id, 'img-1.png')).data).toEqual(png)
  })
})
