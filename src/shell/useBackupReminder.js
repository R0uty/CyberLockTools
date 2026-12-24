import { useCallback, useEffect, useMemo, useState } from 'react'
import { backupReminder, readBackupRecord, snoozeBackup } from '../backup/reminder.js'

// The reminder for the open vault, or null. `reload` reads the record again after a backup.
export function useBackupReminder({ store, vaultId, notes, enabled }) {
  const [state, setState] = useState(null)

  const reload = useCallback(() => {
    if (!enabled || !vaultId) return Promise.resolve()
    return Promise.resolve()
      .then(() => readBackupRecord(store, vaultId))
      .then((record) => setState({ vaultId, record, now: Date.now() }))
      .catch(() => {})
  }, [store, vaultId, enabled])

  useEffect(() => {
    reload()
  }, [reload])

  const snooze = () => snoozeBackup(store, vaultId, Date.now())
    .then((record) => setState({ vaultId, record, now: Date.now() }))
    .catch(() => setState(null))

  const message = useMemo(
    () => (enabled && state?.vaultId === vaultId && vaultId ? backupReminder(notes, state.record, state.now) : null),
    [enabled, state, vaultId, notes],
  )
  return { message, snooze, reload }
}
