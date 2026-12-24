import { useCallback, useEffect, useRef, useState } from 'react'
import { readLocalValue, writeLocalValue } from '../utils/localStorage.js'

const ASKED_KEY = 'rb-storage-asked'
const ASK_AGAIN_MS = 7 * 24 * 60 * 60 * 1000

// Asks the browser never to clear Rootbook's data when space runs low. Some browsers show a
// question, so it is asked after a save, not on arrival, and at most once a week.
// `refused` is true once the browser said no.
export function usePersistentStorage(enabled) {
  const [refused, setRefused] = useState(false)
  const askedRef = useRef(false)

  const check = useCallback(async (mayAsk) => {
    const storage = globalThis.navigator?.storage
    if (!enabled || !storage?.persisted || !storage.persist) return
    try {
      if (await storage.persisted()) {
        setRefused(false)
        return
      }
      const asked = Number(readLocalValue(ASKED_KEY, '0'))
      if (Date.now() - asked < ASK_AGAIN_MS) setRefused(true)
      else if (mayAsk) {
        writeLocalValue(ASKED_KEY, Date.now())
        setRefused(!(await storage.persist()))
      }
    } catch {
      // Nothing to tell: the browser did not answer.
    }
  }, [enabled])

  useEffect(() => {
    // Later, not during the effect: the answer sets state.
    Promise.resolve().then(() => check(false))
  }, [check])

  const askAfterSave = useCallback(() => {
    if (askedRef.current) return
    askedRef.current = true
    check(true)
  }, [check])

  return { refused, askAfterSave }
}
