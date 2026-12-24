// When to suggest a backup. The time of the last one is kept per vault in `meta`, in plain text:
// `backup:<vaultId>` → `{ at?, snoozedUntil? }`.

const DAY_MS = 24 * 60 * 60 * 1000
export const REMIND_DAYS = 14
const SNOOZE_DAYS = 7

const keyOf = (vaultId) => `backup:${vaultId}`

export const readBackupRecord = async (store, vaultId) => (await store.getMeta(keyOf(vaultId))) ?? {}

/** `at`: when the notes in the backup were read. */
export const recordBackup = (store, vaultId, at) => store.setMeta(keyOf(vaultId), { at: new Date(at).toISOString() })

export async function snoozeBackup(store, vaultId, now) {
  const record = { ...(await readBackupRecord(store, vaultId)), snoozedUntil: new Date(now + SNOOZE_DAYS * DAY_MS).toISOString() }
  await store.setMeta(keyOf(vaultId), record)
  return record
}

/** What to say, or null when no reminder is due. */
export function backupReminder(notes, record, now) {
  // A vault nobody has written in yet: at most the untouched Welcome note.
  if (notes.length === 0 || (notes.length === 1 && (notes[0].rev ?? 0) <= 1)) return null
  if (record.snoozedUntil && Date.parse(record.snoozedUntil) > now) return null
  const age = (iso) => (now - Date.parse(iso)) / DAY_MS
  if (record.at) {
    const days = Math.floor(age(record.at))
    if (days < REMIND_DAYS || !notes.some((note) => note.updatedAt > record.at)) return null
    return `This vault changed since its last backup, ${days} days ago.`
  }
  return notes.some((note) => age(note.createdAt) >= REMIND_DAYS) ? 'This vault has no backup recorded.' : null
}
