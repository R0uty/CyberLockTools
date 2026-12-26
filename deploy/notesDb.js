// The notes on the home server: one SQLite file. The only file that uses node:sqlite, which this
// Node version still marks as experimental. Same rules as the browser's stores (src/vault).
import { Buffer } from 'node:buffer'
import { DatabaseSync, backup } from 'node:sqlite'
import { keepCutoff, keptEntry, MAX_VERSIONS, restoredNote, worthKeeping } from '../src/vault/kept.js'
import { createNote, normalizePath } from '../src/vault/note.js'
import { conflictError, nextRevision, vaultGone } from '../src/vault/store.js'
import { newId } from '../src/utils/browserCrypto.js'
import { WELCOME_SERVER } from '../src/vault/welcome.js'

const VERSION = 1
const SCHEMA = `
  CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);
  CREATE TABLE sessions (hash TEXT PRIMARY KEY, usedAt INTEGER NOT NULL);
  CREATE TABLE meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);
  CREATE TABLE vaults (id TEXT PRIMARY KEY, data TEXT NOT NULL, changed INTEGER NOT NULL);
  CREATE TABLE notes (id TEXT PRIMARY KEY, vaultId TEXT NOT NULL, path TEXT NOT NULL, data TEXT NOT NULL, UNIQUE (vaultId, path));
  CREATE TABLE kept (id TEXT PRIMARY KEY, vaultId TEXT NOT NULL, noteId TEXT NOT NULL, kind TEXT NOT NULL, at TEXT NOT NULL, data TEXT NOT NULL);
  CREATE INDEX kept_vault ON kept (vaultId, kind);
  CREATE INDEX kept_note ON kept (noteId, kind);
  CREATE TABLE images (vaultId TEXT NOT NULL, name TEXT NOT NULL, type TEXT NOT NULL, data BLOB NOT NULL, PRIMARY KEY (vaultId, name));
  PRAGMA user_version = ${VERSION};
`

const coded = (code, message) => Object.assign(new Error(message), { code })
const text = (value, what) => {
  if (typeof value !== 'string' || value === '') throw coded('BAD_REQUEST', `${what} is missing`)
  return value
}
const list = (value, what) => {
  if (!Array.isArray(value)) throw coded('BAD_REQUEST', `${what} is missing`)
  return value.map((item) => text(item, what))
}
const parse = (row) => (row ? JSON.parse(row.data) : null)

export function openNotesDb(file, { now = Date.now, firstVault = true } = {}) {
  const db = new DatabaseSync(file)
  db.exec('PRAGMA busy_timeout = 5000; PRAGMA journal_mode = WAL; PRAGMA synchronous = FULL; PRAGMA temp_store = MEMORY;')
  const prepared = new Map()
  const sql = (query) => {
    if (!prepared.has(query)) prepared.set(query, db.prepare(query))
    return prepared.get(query)
  }
  const inOne = (work) => {
    db.exec('BEGIN IMMEDIATE')
    try {
      const result = work()
      db.exec('COMMIT')
      return result
    } catch (err) {
      db.exec('ROLLBACK')
      throw err
    }
  }

  inOne(() => {
    const { user_version: version } = db.prepare('PRAGMA user_version').get()
    if (version > VERSION) throw new Error('These notes were written by a newer Rootbook.')
    if (version === 0) db.exec(SCHEMA)
  })

  const getSetting = (key) => sql('SELECT value FROM settings WHERE key = ?').get(key)?.value ?? null
  const setSetting = (key, value) => sql('INSERT INTO settings VALUES (?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value').run(key, String(value))

  // Every change gets the next number, kept with the vault it was in, so another device can tell
  // which vault to read again. `prev` is the number that vault had before.
  const count = () => {
    const n = Number(getSetting('counter') ?? 0) + 1
    setSetting('counter', n)
    return n
  }
  const vaultChanged = (vaultId) => {
    const prev = sql('SELECT changed FROM vaults WHERE id = ?').get(vaultId)?.changed ?? 0
    const n = count()
    sql('UPDATE vaults SET changed = ? WHERE id = ?').run(n, vaultId)
    return { vaultId, n, prev }
  }
  const listChanged = () => {
    const prev = Number(getSetting('vaultsChanged') ?? 0)
    const n = count()
    setSetting('vaultsChanged', n)
    return { vaults: true, n, prev }
  }

  const getVault = (id) => parse(sql('SELECT data FROM vaults WHERE id = ?').get(text(id, 'vault')))
  const requireVault = (id) => {
    const vault = getVault(id)
    if (!vault) throw vaultGone()
    return vault
  }
  const getNote = (id) => parse(sql('SELECT data FROM notes WHERE id = ?').get(text(id, 'note')))
  const writeNote = (note) => sql(`INSERT INTO notes VALUES (?, ?, ?, ?)
    ON CONFLICT (id) DO UPDATE SET vaultId = excluded.vaultId, path = excluded.path, data = excluded.data`)
    .run(note.id, note.vaultId, note.path, JSON.stringify(note))
  const taken = (vaultId, path) => sql('SELECT id FROM notes WHERE vaultId = ? AND path = ?').get(vaultId, path)
  const addKept = (entry) => sql('INSERT INTO kept VALUES (?, ?, ?, ?, ?, ?)')
    .run(entry.id, entry.vaultId, entry.noteId, entry.kind, entry.at, JSON.stringify(entry))
  const keptList = (column, id, kind) => ({
    entries: sql(`SELECT data FROM kept WHERE ${column} = ? AND kind = ? ORDER BY at DESC, json_extract(data, '$.note.rev') DESC`).all(text(id, 'id'), kind).map(parse),
    unreadable: 0,
  })
  const dropVersions = (noteId) => sql("DELETE FROM kept WHERE noteId = ? AND kind = 'version'").run(noteId)

  const addVault = ({ name, kind, id }) => {
    const known = id && getVault(id)
    // The reply to the first try was lost.
    if (known) return { value: known }
    const vault = { id: id ?? newId(), name: text(name, 'name'), kind: text(kind, 'kind'), createdAt: new Date(now()).toISOString() }
    const change = listChanged()
    sql('INSERT INTO vaults VALUES (?, ?, ?)').run(vault.id, JSON.stringify(vault), change.n)
    return { value: vault, change }
  }

  // What the app may ask for. Each returns `{ value, change?, at? }`.
  const calls = {
    listVaults: () => ({
      value: sql('SELECT data FROM vaults').all().map(parse).sort((a, b) => (a.createdAt < b.createdAt ? -1 : a.createdAt > b.createdAt ? 1 : 0)),
      at: Number(getSetting('vaultsChanged') ?? 0),
    }),
    createVault: (vault) => addVault(vault ?? {}),
    renameVault(id, name) {
      const vault = { ...requireVault(id), name: text(name, 'name') }
      sql('UPDATE vaults SET data = ? WHERE id = ?').run(JSON.stringify(vault), id)
      return { value: vault, change: listChanged() }
    },
    deleteVault(id) {
      text(id, 'vault')
      sql('DELETE FROM vaults WHERE id = ?').run(id)
      for (const table of ['notes', 'kept', 'images']) sql(`DELETE FROM ${table} WHERE vaultId = ?`).run(id)
      sql('DELETE FROM meta WHERE key = ?').run(`backup:${id}`)
      const change = listChanged()
      ensureVault()
      return { change }
    },
    listNotes: (vaultId) => ({
      value: sql('SELECT data FROM notes WHERE vaultId = ?').all(text(vaultId, 'vault')).map(parse),
      at: sql('SELECT changed FROM vaults WHERE id = ?').get(vaultId)?.changed ?? 0,
    }),
    getNote: (id) => ({ value: getNote(id) }),
    putNote(note, { keepVersion = false } = {}) {
      for (const field of ['id', 'vaultId', 'path', 'createdAt']) text(note?.[field], field)
      if (typeof note.body !== 'string') throw coded('BAD_REQUEST', 'body is missing')
      requireVault(note.vaultId)
      const path = normalizePath(note.path)
      const existing = getNote(note.id) ?? undefined
      const rev = nextRevision(existing, note)
      if (rev === null) {
        // This very save already went through and its reply was lost: not a conflict.
        const same = existing && existing.rev === (note.rev ?? 0) + 1 && existing.vaultId === note.vaultId && existing.path === path && existing.body === note.body
        if (same) return { value: existing }
        throw conflictError()
      }
      const other = taken(note.vaultId, path)
      if (other && other.id !== note.id) throw coded('PATH_TAKEN', `Path already exists: ${path}`)
      const time = now()
      const stored = { ...note, path, createdAt: existing ? existing.createdAt : note.createdAt, updatedAt: new Date().toISOString(), rev }
      const lastAt = sql("SELECT max(at) AS at FROM kept WHERE noteId = ? AND kind = 'version'").get(note.id).at ?? undefined
      if (existing && worthKeeping(existing, stored, { lastAt, force: keepVersion, now: time })) {
        addKept(keptEntry(existing, 'version', time))
        const cutoff = keepCutoff(time)
        const versions = sql("SELECT id, at FROM kept WHERE noteId = ? AND kind = 'version' ORDER BY at DESC, json_extract(data, '$.note.rev') DESC").all(note.id)
        versions.forEach((entry, i) => {
          if (i >= MAX_VERSIONS || entry.at < cutoff) sql('DELETE FROM kept WHERE id = ?').run(entry.id)
        })
      }
      writeNote(stored)
      return { value: stored, change: vaultChanged(note.vaultId) }
    },
    deleteNote(id) {
      const note = getNote(id)
      if (!note) return {}
      addKept(keptEntry(note, 'deleted', now()))
      sql('DELETE FROM notes WHERE id = ?').run(id)
      return { change: vaultChanged(note.vaultId) }
    },
    listTrash: (vaultId) => ({ value: keptList('vaultId', vaultId, 'deleted') }),
    restoreNote(entryId) {
      const entry = parse(sql("SELECT data FROM kept WHERE id = ? AND kind = 'deleted'").get(text(entryId, 'entry')))
      if (!entry) return { value: null }
      let n = 1
      while (taken(entry.vaultId, restoredNote(entry.note, n, now()).path)) n += 1
      const note = restoredNote(entry.note, n, now())
      writeNote(note)
      sql('DELETE FROM kept WHERE id = ?').run(entryId)
      return { value: note, change: vaultChanged(note.vaultId) }
    },
    deleteFromTrash(entryIds) {
      for (const id of list(entryIds, 'entries')) {
        const entry = parse(sql("SELECT data FROM kept WHERE id = ? AND kind = 'deleted'").get(id))
        if (!entry) continue
        sql('DELETE FROM kept WHERE id = ?').run(id)
        dropVersions(entry.noteId)
      }
      return {}
    },
    listVersions: (noteId) => ({ value: keptList('noteId', noteId, 'version') }),
    clearVersions(noteId) {
      dropVersions(text(noteId, 'note'))
      return {}
    },
    expireVersions(cutoff) {
      sql("DELETE FROM kept WHERE kind = 'version' AND at < ?").run(text(cutoff, 'cutoff'))
      return {}
    },
    putImage({ vaultId, name, type, data } = {}) {
      requireVault(vaultId)
      const bytes = Buffer.from(text(data, 'data'), 'base64')
      const existing = sql('SELECT type, data FROM images WHERE vaultId = ? AND name = ?').get(vaultId, text(name, 'name'))
      if (existing) {
        if (existing.type === type && bytes.equals(existing.data)) return {}
        throw new Error('This image is already stored.')
      }
      sql('INSERT INTO images VALUES (?, ?, ?, ?)').run(vaultId, name, text(type, 'type'), bytes)
      return {}
    },
    getImage(vaultId, name) {
      const image = sql('SELECT * FROM images WHERE vaultId = ? AND name = ?').get(text(vaultId, 'vault'), text(name, 'name'))
      return { value: image ? { vaultId, name, type: image.type, data: Buffer.from(image.data).toString('base64') } : null }
    },
    listImageNames: (vaultId) => ({ value: sql('SELECT name FROM images WHERE vaultId = ?').all(text(vaultId, 'vault')).map((row) => row.name) }),
    deleteImages(vaultId, names) {
      for (const name of list(names, 'names')) sql('DELETE FROM images WHERE vaultId = ? AND name = ?').run(text(vaultId, 'vault'), name)
      return {}
    },
    getMeta(key) {
      const row = sql('SELECT value FROM meta WHERE key = ?').get(text(key, 'key'))
      return { value: row ? JSON.parse(row.value) : undefined }
    },
    setMeta(key, value) {
      sql('INSERT INTO meta VALUES (?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value').run(text(key, 'key'), JSON.stringify(value ?? null))
      return {}
    },
    changes: () => ({
      value: {
        vaults: Number(getSetting('vaultsChanged') ?? 0),
        byVault: Object.fromEntries(sql('SELECT id, changed FROM vaults').all().map((row) => [row.id, row.changed])),
        backupFailed: getSetting('backupFailed') === '1',
      },
    }),
  }

  // The server makes the first vault, so two new devices cannot each make one.
  function ensureVault() {
    if (!firstVault || sql('SELECT 1 FROM vaults LIMIT 1').get()) return
    const { value: vault } = addVault({ name: 'My vault', kind: 'personal' })
    calls.putNote(createNote({ vaultId: vault.id, path: 'Welcome.md', body: WELCOME_SERVER }))
  }
  inOne(ensureVault)

  return {
    getSetting,
    setSetting,
    has: (name) => Object.hasOwn(calls, name),
    call: (name, args) => inOne(() => calls[name](...args)),
    addSession: (hash) => sql('INSERT INTO sessions VALUES (?, ?)').run(hash, now()),
    /** Whether the session is known and was used after `since`; marks it used, at most hourly. */
    useSession(hash, since) {
      const row = sql('SELECT usedAt FROM sessions WHERE hash = ?').get(hash)
      if (!row || row.usedAt < since) return false
      if (now() - row.usedAt > 60 * 60 * 1000) sql('UPDATE sessions SET usedAt = ? WHERE hash = ?').run(now(), hash)
      return true
    },
    dropSession: (hash) => sql('DELETE FROM sessions WHERE hash = ?').run(hash),
    dropSessions: (before = Infinity) => (before === Infinity
      ? sql('DELETE FROM sessions').run()
      : sql('DELETE FROM sessions WHERE usedAt < ?').run(before)),
    backupTo: (target) => backup(db, target),
    close: () => db.close(),
  }
}

/** Throws unless the file is a whole database. */
export function checkBackup(file) {
  const copy = new DatabaseSync(file)
  try {
    // One plain file, with nothing beside it.
    copy.exec('PRAGMA journal_mode = DELETE')
    const { quick_check: result } = copy.prepare('PRAGMA quick_check').get()
    if (result !== 'ok') throw new Error(`The copy is damaged: ${result}`)
  } finally {
    copy.close()
  }
}
