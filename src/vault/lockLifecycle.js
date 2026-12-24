// Turning the vault lock on and off, and changing its passphrase, recovery key and auto-lock
// time. See "Turn on, turn off, change" in
// docs/superpowers/specs/2026-12-17-rootbook-vault-lock-design.md.
//
// Every seal, open, unwrap and rewrap happens before a write transaction opens: awaiting
// WebCrypto inside one would let it auto-commit. Each write transaction then re-checks, with
// plain IndexedDB reads only, that nothing changed since the records were read, so a second
// tab can never leave plain and sealed records mixed or bring a removed lock back.

import { passphraseProblem } from '../utils/passphrase.js'
import { removeLocalValue } from '../utils/localStorage.js'
import { runTransaction } from './indexedDbStore.js'
import {
  createLock, openImage, openKept, openNote, openVault, rewrapPassphrase, rewrapRecovery, sealImage, sealKept, sealNote, sealVault, sessionMatches, unlock,
} from './lockCrypto.js'
// Where the retired Lab Notes screen kept its cases in plain text. Turning the lock on deletes
// any copy still there, so no plain-text notes outlive the lock.
const OLD_LAB_NOTES_KEY = 'lab-workspace-cases'

export const AUTO_LOCK_CHOICES = [0, 5, 15, 60]

const MESSAGES = {
  NOT_LOCKED: 'The vault lock is not on.',
  ALREADY_LOCKED: 'The vault lock is already on.',
  LOCK_CHANGED: 'The vault lock was changed in another tab. Reload to continue.',
  DATA_CHANGED: 'Your notes changed while the lock was being set up. Try again.',
  RECORDS_DAMAGED: 'Some notes or images cannot be decrypted. Remove them in Lock settings, then turn the lock off.',
}

const RECOVERED_VAULT = 'Recovered notes'

function coded(code, message = MESSAGES[code], Kind = Error) {
  const err = new Kind(message)
  err.code = code
  return err
}

const isIndexedDb = (store) => store?.kind === 'indexeddb' && store._db

function requireLocked(store) {
  if (!isIndexedDb(store) || !store.encrypted || !store._session) throw coded('NOT_LOCKED', undefined, TypeError)
}

function weakCheck(passphrase) {
  const problem = passphraseProblem(passphrase)
  if (problem !== null) throw coded('WEAK_PASSPHRASE', problem)
}

const readLock = (db) => runTransaction(db, 'meta', 'readonly', (tx) => tx.objectStore('meta').get('lock'))

function readAll(db) {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(['vaults', 'notes', 'images', 'kept'], 'readonly')
    const vaults = tx.objectStore('vaults').getAll()
    const notes = tx.objectStore('notes').getAll()
    const images = tx.objectStore('images').getAll()
    const kept = tx.objectStore('kept').getAll()
    tx.oncomplete = () => resolve({ vaults: vaults.result, notes: notes.result, images: images.result, kept: kept.result })
    tx.onabort = () => reject(tx.error ?? new Error('Transaction aborted'))
  })
}

// Every write changes a stored record (updatedAt for plain ones, iv and blob for sealed ones),
// so equal serialisations mean nobody wrote it since `before` was read.
function unchanged(now, before) {
  if (now.length !== before.length) return false
  const seen = new Map(before.map((r) => [r.id, JSON.stringify(r)]))
  return now.every((r) => seen.get(r.id) === JSON.stringify(r))
}

// Images are added or deleted, never changed, so the same names mean nothing changed.
const imageKey = (vaultId, name) => `${vaultId}/${name}`
function sameImages(keysNow, before) {
  const seen = new Set(before.map((i) => imageKey(i.vaultId, i.name)))
  return keysNow.length === before.length && keysNow.every(([vaultId, name]) => seen.has(imageKey(vaultId, name)))
}

/**
 * One readwrite transaction over vaults, notes, images, kept and meta that replaces every record.
 * Before any put it checks that meta 'lock' presence is `expectLock` (else `lockCode`) and
 * that every stored record still equals the raw copy read earlier (`raw`), else DATA_CHANGED,
 * so an edit saved in between is never overwritten. `failAt` (test seam) aborts with
 * COMMIT_FAILED after that many puts have succeeded.
 */
function replaceAll(db, { expectLock, raw, vaults, notes, images, kept, lock, lockCode, failAt }) {
  return new Promise((resolve, reject) => {
    let staleCode = null
    let failed = false
    const tx = db.transaction(['vaults', 'notes', 'images', 'kept', 'meta'], 'readwrite')
    tx.oncomplete = () => resolve()
    tx.onabort = () => {
      if (staleCode) reject(coded(staleCode))
      else if (failed) reject(coded('COMMIT_FAILED', 'Nothing was changed: the write was interrupted.'))
      else reject(tx.error ?? new Error('Transaction aborted'))
    }
    const meta = tx.objectStore('meta')
    const vaultStore = tx.objectStore('vaults')
    const noteStore = tx.objectStore('notes')
    const imageStore = tx.objectStore('images')
    const keptStore = tx.objectStore('kept')
    const lockRead = meta.get('lock')
    const keptNow = keptStore.getAll()
    const imagesNow = imageStore.getAllKeys()
    const vaultsNow = vaultStore.getAll()
    const notesNow = noteStore.getAll()
    notesNow.onsuccess = () => {
      // Requests in one transaction complete in order, so the others are done.
      if ((lockRead.result !== undefined) !== expectLock) staleCode = lockCode
      else if (
        !unchanged(vaultsNow.result, raw.vaults) ||
        !unchanged(notesNow.result, raw.notes) ||
        !unchanged(keptNow.result, raw.kept) ||
        !sameImages(imagesNow.result, raw.images)
      ) {
        staleCode = 'DATA_CHANGED'
      }
      if (staleCode) {
        tx.abort()
        return
      }
      let puts = 0
      const counted = (request) => {
        request.onsuccess = () => {
          puts += 1
          if (failAt !== undefined && puts === failAt && !failed) {
            failed = true
            tx.abort()
          }
        }
      }
      for (const v of vaults) counted(vaultStore.put(v))
      for (const n of notes) counted(noteStore.put(n))
      for (const i of images) counted(imageStore.put(i))
      for (const k of kept) counted(keptStore.put(k))
      counted(lock === null ? meta.delete('lock') : meta.put(lock, 'lock'))
    }
  })
}

// Opens every record, or resolves null if any will not open.
async function openAll(records, open) {
  const results = await Promise.allSettled(records.map(open))
  return results.every((r) => r.status === 'fulfilled') ? results.map((r) => r.value) : null
}

// The raw records that will not open with `session`.
async function scanDamaged(session, raw) {
  const failing = async (records, open) => {
    const results = await Promise.allSettled(records.map((rec) => open(session, rec)))
    return records.filter((_, i) => results[i].status === 'rejected')
  }
  return {
    vaults: await failing(raw.vaults, openVault),
    notes: await failing(raw.notes, openNote),
    images: await failing(raw.images, openImage),
    kept: await failing(raw.kept, openKept),
  }
}

// Lock records are plain JSON; equal serialisations mean nobody rewrote it meanwhile.
const sameLock = (a, b) => a !== undefined && b !== undefined && JSON.stringify(a) === JSON.stringify(b)

/**
 * Writes `next` as meta 'lock' only if the stored record still equals `previous`
 * (compare-and-swap), else rejects LOCK_CHANGED.
 */
function swapLock(db, previous, next) {
  return new Promise((resolve, reject) => {
    let stale = false
    const tx = db.transaction('meta', 'readwrite')
    tx.oncomplete = () => resolve()
    tx.onabort = () => reject(stale ? coded('LOCK_CHANGED') : (tx.error ?? new Error('Transaction aborted')))
    const store = tx.objectStore('meta')
    const read = store.get('lock')
    read.onsuccess = () => {
      const current = read.result
      const value = typeof next === 'function' ? (current === undefined ? undefined : next(current)) : next
      if (value === undefined || (previous !== undefined && !sameLock(current, previous))) {
        stale = true
        tx.abort()
        return
      }
      store.put(value, 'lock')
    }
  })
}

/**
 * Creates the lock (the slow key derivation) up front so the recovery key can be shown
 * before anything is written. `commit()` then seals every
 * vault, note, image and kept entry in memory, and writes them and the lock in one transaction.
 *
 * @param {object} store a plain IndexedDB store
 * @param {string} passphrase
 * @param {{ iterations?: number, autoLockMinutes?: number }} [options]
 * @returns {Promise<{ recoveryKey: string, commit: (opts?: { failAt?: number, beforeWrite?: () => Promise<void> }) => Promise<void> }>}
 */
export async function prepareLock(store, passphrase, { iterations, autoLockMinutes } = {}) {
  if (store?.encrypted) throw coded('ALREADY_LOCKED')
  if (!isIndexedDb(store)) throw coded('NOT_INDEXEDDB', 'The vault lock needs browser storage (IndexedDB).', TypeError)
  weakCheck(passphrase)
  const options = {}
  if (iterations !== undefined) options.iterations = iterations
  if (autoLockMinutes !== undefined) options.autoLockMinutes = autoLockMinutes
  const { record, session, recoveryKey } = await createLock(passphrase, options)
  const db = store._db

  // `beforeWrite` (test seam) runs after the records are read and sealed, before the write.
  async function commit({ failAt, beforeWrite } = {}) {
    if ((await readLock(db)) !== undefined) throw coded('ALREADY_LOCKED')
    const raw = await readAll(db)
    const vaults = await Promise.all(raw.vaults.map((v) => sealVault(session, v)))
    const notes = await Promise.all(raw.notes.map((n) => sealNote(session, n)))
    const images = await Promise.all(raw.images.map((i) => sealImage(session, i)))
    const kept = await Promise.all(raw.kept.map((k) => sealKept(session, k)))
    await beforeWrite?.()
    await replaceAll(db, { expectLock: false, raw, vaults, notes, images, kept, lock: record, lockCode: 'ALREADY_LOCKED', failAt })
    removeLocalValue(OLD_LAB_NOTES_KEY)
  }

  return { recoveryKey, commit }
}

/**
 * Turns the lock off: checks the passphrase, opens every record in memory, then one
 * transaction writes the plain records and deletes the lock.
 */
export async function disableLock(store, passphrase, { failAt, beforeWrite } = {}) {
  requireLocked(store)
  const db = store._db
  const record = await readLock(db)
  if (record === undefined) throw coded('LOCK_CHANGED')
  const session = await unlock(record, passphrase, 'passphrase')
  const raw = await readAll(db)
  const vaults = await openAll(raw.vaults, (v) => openVault(session, v))
  const notes = await openAll(raw.notes, (n) => openNote(session, n))
  const images = await openAll(raw.images, (i) => openImage(session, i))
  const kept = await openAll(raw.kept, (k) => openKept(session, k))
  if (!vaults || !notes || !images || !kept) throw coded('RECORDS_DAMAGED')
  await beforeWrite?.()
  await replaceAll(db, { expectLock: true, raw, vaults, notes, images, kept, lock: null, lockCode: 'LOCK_CHANGED', failAt })
}

// Reads the lock fresh and returns it with a session proven to match it: from `current`
// unless the store was unlocked with the recovery key, in which case `current` may be left out.
async function verified(store, current) {
  const record = await readLock(store._db)
  if (record === undefined) throw coded('LOCK_CHANGED')
  if (current === undefined && store._session.unlockedBy === 'recovery') {
    // Another tab may have turned the lock off and on again with a new secret: rewrapping
    // this session's old secret into the new record would lose every note.
    if (!(await sessionMatches(record, store._session))) throw coded('LOCK_CHANGED')
    return { record, session: store._session }
  }
  const session = await unlock(record, current, 'passphrase')
  return { record, session }
}

/**
 * Rewraps the vault secret under a new passphrase; rewrites meta 'lock' only.
 * `current` is required unless the store was unlocked with the recovery key.
 * `iterations` is accepted but the rewrap keeps the record's own count.
 */
export async function changePassphrase(store, { current, next } = {}) {
  requireLocked(store)
  weakCheck(next)
  const { record, session } = await verified(store, current)
  const updated = await rewrapPassphrase(record, session, next)
  await swapLock(store._db, record, updated)
}

/**
 * Makes a new recovery key, so the old one stops working; rewrites meta 'lock' only.
 * `current` is required unless the store was unlocked with the recovery key.
 *
 * @returns {Promise<string>} the new recovery key
 */
export async function newRecoveryKey(store, current) {
  requireLocked(store)
  const { record, session } = await verified(store, current)
  const { record: updated, recoveryKey } = await rewrapRecovery(record, session)
  await swapLock(store._db, record, updated)
  return recoveryKey
}

/** Sets the auto-lock time in minutes (0 = never); rewrites `autoLockMinutes` only. */
export async function setAutoLock(store, minutes) {
  requireLocked(store)
  if (!AUTO_LOCK_CHOICES.includes(minutes)) throw new RangeError(`Auto-lock must be one of ${AUTO_LOCK_CHOICES.join(', ')} minutes`)
  await swapLock(store._db, undefined, (lock) => ({ ...lock, autoLockMinutes: minutes }))
}

// A session from a lock that was since replaced in another tab opens nothing: every record
// would look damaged. Refuse instead.
async function requireSameLock(store) {
  const record = await readLock(store._db)
  if (record?.check?.data !== store._session.lockId) throw coded('LOCK_CHANGED')
}

/**
 * Lists the sealed records in this browser that will not open with this session: every
 * vault, note, image and kept entry (trash and older versions), not only those a listing happened to read.
 *
 * @returns {Promise<{ vaults: string[], notes: { id: string, vaultId: string }[], images: { vaultId: string, name: string }[], kept: { id: string, vaultId: string }[] }>}
 */
export async function findDamaged(store) {
  requireLocked(store)
  await requireSameLock(store)
  const damaged = await scanDamaged(store._session, await readAll(store._db))
  return {
    vaults: damaged.vaults.map((v) => v.id),
    notes: damaged.notes.map((n) => ({ id: n.id, vaultId: n.vaultId })),
    images: damaged.images.map((i) => ({ vaultId: i.vaultId, name: i.name })),
    kept: damaged.kept.map((k) => ({ id: k.id, vaultId: k.vaultId })),
  }
}

/**
 * Deletes the records that will not open, which cannot be recovered. A damaged vault that
 * still has readable notes, in the trash or not, is replaced, under the same id, by a vault named "Recovered notes"
 * so its notes stay reachable. One transaction checks the lock is still the one this session
 * belongs to (else LOCK_CHANGED) and skips any record rewritten since the scan.
 * `beforeWrite` is a test seam run between the scan and the write.
 *
 * @returns {Promise<{ notes: number, images: number, kept: number, vaults: number, recovered: number }>}
 */
export async function removeDamaged(store, { beforeWrite } = {}) {
  requireLocked(store)
  await requireSameLock(store)
  const db = store._db
  const session = store._session
  const raw = await readAll(db)
  const damaged = await scanDamaged(session, raw)
  const badNotes = new Set(damaged.notes.map((n) => n.id))
  const badKept = new Set(damaged.kept.map((k) => k.id))
  const readable = [
    ...raw.notes.filter((n) => !badNotes.has(n.id)),
    ...raw.kept.filter((k) => k.kind === 'deleted' && !badKept.has(k.id)),
  ]
  const keptVaultIds = new Set(readable.map((n) => n.vaultId))
  const replacements = new Map()
  for (const v of damaged.vaults) {
    if (!keptVaultIds.has(v.id)) continue
    const vault = { id: v.id, name: RECOVERED_VAULT, kind: 'personal', createdAt: new Date().toISOString() }
    replacements.set(v.id, await sealVault(session, vault))
  }
  await beforeWrite?.()

  return new Promise((resolve, reject) => {
    const result = { notes: 0, images: 0, kept: 0, vaults: 0, recovered: 0 }
    let changed = false
    const tx = db.transaction(['vaults', 'notes', 'images', 'kept', 'meta'], 'readwrite')
    tx.oncomplete = () => resolve(result)
    tx.onabort = () => reject(changed ? coded('LOCK_CHANGED') : (tx.error ?? new Error('Transaction aborted')))
    const vaultStore = tx.objectStore('vaults')
    const noteStore = tx.objectStore('notes')
    const imageStore = tx.objectStore('images')
    const keptStore = tx.objectStore('kept')
    const lockRead = tx.objectStore('meta').get('lock')
    lockRead.onsuccess = () => {
      if (lockRead.result?.check?.data !== session.lockId) {
        changed = true
        tx.abort()
        return
      }
      // Each record is removed only if it is still exactly the damaged copy that was scanned.
      const each = (objectStore, rec, act) => {
        const now = objectStore.get(rec.id)
        now.onsuccess = () => {
          if (now.result !== undefined && JSON.stringify(now.result) === JSON.stringify(rec)) act()
        }
      }
      for (const n of damaged.notes) {
        each(noteStore, n, () => {
          noteStore.delete(n.id)
          result.notes += 1
        })
      }
      for (const k of damaged.kept) {
        each(keptStore, k, () => {
          keptStore.delete(k.id)
          result.kept += 1
        })
      }
      // Images never change under one lock, so the scanned copy is the stored one.
      for (const i of damaged.images) {
        imageStore.delete([i.vaultId, i.name])
        result.images += 1
      }
      for (const v of damaged.vaults) {
        each(vaultStore, v, () => {
          if (replacements.has(v.id)) {
            vaultStore.put(replacements.get(v.id))
            result.recovered += 1
          } else {
            vaultStore.delete(v.id)
            // Nothing can show these once their vault is gone.
            for (const i of raw.images) if (i.vaultId === v.id) imageStore.delete([i.vaultId, i.name])
            for (const k of raw.kept) if (k.vaultId === v.id) keptStore.delete(k.id)
            result.vaults += 1
          }
        })
      }
    }
  })
}
