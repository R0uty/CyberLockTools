// A nightly copy of the notes, beside the database. Keeps the newest 14.
import { mkdirSync, readdirSync, renameSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { checkBackup } from './notesDb.js'

const KEEP = 14
const HOUR_MS = 60 * 60 * 1000
const NIGHT_HOUR = 3
const NAME = /^notes-(\d{4}-\d{2}-\d{2})\.db$/

/** The day whose copy should exist by now: it is made at 03:00 (UTC). */
export const dueDay = (now) => new Date(now - NIGHT_HOUR * HOUR_MS).toISOString().slice(0, 10)

export const listBackups = (folder) => readdirSync(folder).filter((name) => NAME.test(name)).sort()

/** Makes the copy that is due, if it is missing. Resolves to its name, or null. */
export async function backUpIfDue(db, folder, now = Date.now()) {
  mkdirSync(folder, { recursive: true, mode: 0o700 })
  const name = `notes-${dueDay(now)}.db`
  if (listBackups(folder).includes(name)) return null
  const unfinished = join(folder, 'unfinished.tmp')
  rmSync(unfinished, { force: true })
  await db.backupTo(unfinished)
  checkBackup(unfinished)
  renameSync(unfinished, join(folder, name))
  for (const old of listBackups(folder).slice(0, -KEEP)) rmSync(join(folder, old))
  return name
}

/** Looks every hour, and at once. Returns a function that stops it. */
export function startBackups(db, folder, log = console.log) {
  const run = async () => {
    try {
      const name = await backUpIfDue(db, folder)
      if (name) log(`Backed up the notes: ${name}`)
      db.setSetting('backupFailed', '0')
    } catch (err) {
      log(`BACKUP FAILED: ${err.message}`)
      try {
        db.setSetting('backupFailed', '1')
      } catch {
        // The disk is probably full; the log has it.
      }
    }
  }
  const first = run()
  const timer = setInterval(run, HOUR_MS)
  return () => {
    clearInterval(timer)
    return first
  }
}
