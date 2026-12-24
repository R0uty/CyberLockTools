import { describe, expect, it } from 'vitest'
import { createMemoryStore } from '../vault/store.js'
import { backupReminder, readBackupRecord, recordBackup, snoozeBackup } from './reminder.js'

const DAY = 24 * 60 * 60 * 1000
const NOW = Date.parse('2026-12-24T12:00:00.000Z')
const ago = (days) => new Date(NOW - days * DAY).toISOString()
const note = (created, updated = created, rev = 2) => ({ createdAt: ago(created), updatedAt: ago(updated), rev })

describe('backupReminder', () => {
  it('stays quiet for new, empty and untouched vaults', () => {
    expect(backupReminder([], {}, NOW)).toBeNull()
    expect(backupReminder([note(90, 90, 1)], {}, NOW)).toBeNull()
    expect(backupReminder([note(13), note(2)], {}, NOW)).toBeNull()
  })
  it('speaks up after 14 days without any backup', () => {
    expect(backupReminder([note(14), note(2)], {}, NOW)).toBe('This vault has no backup recorded.')
  })
  it('after a backup, only when something changed since', () => {
    expect(backupReminder([note(90, 30)], { at: ago(20) }, NOW)).toBeNull()
    expect(backupReminder([note(90, 1)], { at: ago(20) }, NOW)).toBe('This vault changed since its last backup, 20 days ago.')
    expect(backupReminder([note(90, 1)], { at: ago(13) }, NOW)).toBeNull()
  })
  it('can be put off for a week, and a backup starts again', async () => {
    const store = createMemoryStore()
    const notes = [note(90, 1)]
    await recordBackup(store, 'v', NOW - 20 * DAY)
    const snoozed = await snoozeBackup(store, 'v', NOW)
    expect(snoozed.at).toBe(ago(20))
    expect(backupReminder(notes, snoozed, NOW + 6 * DAY)).toBeNull()
    expect(backupReminder(notes, snoozed, NOW + 8 * DAY)).not.toBeNull()
    await recordBackup(store, 'v', NOW)
    expect(await readBackupRecord(store, 'v')).toEqual({ at: ago(0) })
    expect(await readBackupRecord(store, 'other')).toEqual({})
  })
})
