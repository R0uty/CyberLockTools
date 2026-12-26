// Where this browser keeps its notes: in itself (the default), or on the home server that
// serves this page. The server says in the page that it can keep notes.
import { readLocalValue, removeLocalValue, writeLocalValue } from '../utils/localStorage.js'

const PLACE_KEY = 'rootbook-storage-place'
const SESSION_KEY = 'rootbook-server-key'

export const serverKeepsNotes = () => typeof document !== 'undefined' &&
  document.querySelector('meta[name="rootbook-server"]')?.getAttribute('content') === 'notes'

export const notesPlace = () => (readLocalValue(PLACE_KEY) === 'server' ? 'server' : 'browser')
export const setNotesPlace = (place) => (place === 'server' ? writeLocalValue(PLACE_KEY, place) : removeLocalValue(PLACE_KEY))

/** The key a signed-in browser sends. Shared by its tabs, so signing in or out counts for all. */
export const serverKey = {
  read: () => readLocalValue(SESSION_KEY),
  write: (key) => writeLocalValue(SESSION_KEY, key),
  clear: () => removeLocalValue(SESSION_KEY),
}
