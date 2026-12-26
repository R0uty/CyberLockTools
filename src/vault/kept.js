import { newId } from '../utils/browserCrypto.js'

// What the `kept` store holds: notes in the trash (`deleted`) and older versions of notes
// (`version`). See docs/superpowers/specs/2026-12-24-rootbook-note-safety-design.md.

export const KEEP_DAYS = 30
export const MAX_VERSIONS = 50
const VERSION_GAP_MS = 10 * 60 * 1000
const BIG_REMOVAL = 200
const DAY_MS = 24 * 60 * 60 * 1000

/** Entries kept before this ISO time have expired. */
export const keepCutoff = (now) => new Date(now - KEEP_DAYS * DAY_MS).toISOString()

/** Whole days until an entry kept `at` goes, never below 0. */
export const daysLeft = (at, now) => Math.max(0, Math.ceil((Date.parse(at) + KEEP_DAYS * DAY_MS - now) / DAY_MS))

export function keptEntry(note, kind, now) {
  return { id: newId(), vaultId: note.vaultId, noteId: note.id, kind, at: new Date(now).toISOString(), note: structuredClone(note) }
}

// How much of `before` is gone in `after`, taking the change as one replaced stretch.
function removedLength(before, after) {
  const max = Math.min(before.length, after.length)
  let start = 0
  while (start < max && before[start] === after[start]) start += 1
  let end = 0
  while (end < max - start && before[before.length - 1 - end] === after[after.length - 1 - end]) end += 1
  return before.length - start - end
}

/**
 * Whether a save of `next` over `existing` should keep the text it replaces. `lastAt` is when
 * the note's newest version was kept, if it has one.
 */
export function worthKeeping(existing, next, { lastAt, force = false, now }) {
  const before = String(existing?.body ?? '')
  const after = String(next.body ?? '')
  if (before === after || before.trim() === '') return false
  if (force) return true
  const since = now - Date.parse(lastAt ?? existing.createdAt)
  // A time that cannot be read, or lies in the future, never stops a version being kept.
  if (!(since >= 0 && since < VERSION_GAP_MS)) return true
  return removedLength(before, after) >= BIG_REMOVAL
}

/** `Findings/a.md`, then `Findings/a 2.md`, and so on. */
export const numberedPath = (path, n) => (n === 1 ? path : path.replace(/(\.md)?$/i, ` ${n}$1`))

/** What putting `note` back writes: one revision on, so a tab still holding the old one clashes. */
export function restoredNote(note, n, now) {
  return { ...structuredClone(note), path: numberedPath(note.path, n), rev: (note.rev ?? 0) + 1, updatedAt: new Date(now).toISOString() }
}
