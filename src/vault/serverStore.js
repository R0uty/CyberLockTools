import { byPath } from './store.js'
import { serverKey } from './storagePlace.js'

const TIMEOUT_MS = 15000
// Pictures are bigger, and Wi-Fi may be slow.
const IMAGE_TIMEOUT_MS = 60000
const POLL_MS = 5000
// Browsers let about 64 KB outlive the page.
const OUTLIVES_PAGE = 60000

const coded = (code, message) => Object.assign(new Error(message), { code })

/** The server could not be reached, or wants the password again. Trying later may work. */
export const isAway = (err) => err?.code === 'OFFLINE' || err?.code === 'SIGNED_OUT'

/** Whether a note's text is small enough to still be sent while its page closes. */
export const outlivesPage = (body) => new TextEncoder().encode(JSON.stringify(body)).length < OUTLIVES_PAGE - 2000

function toBase64(bytes) {
  let text = ''
  for (let i = 0; i < bytes.length; i += 0x8000) text += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
  return btoa(text)
}
const fromBase64 = (text) => Uint8Array.from(atob(text), (char) => char.charCodeAt(0))

/**
 * Keeps notes on the home server (deploy/api.js). Offers what every VaultStore does (store.js), and:
 * - `signIn(password)`, `signOut()`
 * - `onStatus(fn)`: calls back with 'ok', 'offline' or 'signed-out', now and on every change
 * - `watch({ onVault, onVaults, onInfo })`: calls back when another device changed something
 */
export function createServerStore({ base = '', key = serverKey, fetch = (...args) => globalThis.fetch(...args), pollMs = POLL_MS, timeoutMs = TIMEOUT_MS } = {}) {
  let status = 'ok'
  const listeners = new Set()
  const setStatus = (next) => {
    if (next === status) return
    status = next
    for (const listener of [...listeners]) listener(next)
  }

  // The number of the last change this page has read, for the list of vaults and for each vault.
  const seen = new Map()
  const VAULTS = 'vaults'
  // A read that failed is due again, as soon as the server answers.
  const readAs = async (name, call) => {
    let reply
    try {
      reply = await call()
    } catch (err) {
      if (!seen.has(name)) seen.set(name, -1)
      throw err
    }
    seen.set(name, Math.max(reply.at, seen.get(name) ?? 0))
    return reply.value
  }
  // Our own change needs no reading again, unless another device's came just before it.
  const ownChange = ({ vaults, vaultId, n, prev }) => {
    const name = vaults ? VAULTS : `vault:${vaultId}`
    if (seen.get(name) === prev) seen.set(name, n)
  }

  const send = async (path, body, { timeout = timeoutMs, outlive = false } = {}) => {
    const text = JSON.stringify(body)
    const secret = key.read()
    const post = (keepalive) => fetch(`${base}/api/${path}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...(secret ? { Authorization: `Bearer ${secret}` } : {}) },
      body: text,
      cache: 'no-store',
      credentials: 'omit',
      keepalive,
      signal: AbortSignal.timeout(timeout),
    })
    let reply
    let status
    try {
      const small = outlive && new TextEncoder().encode(text).length < OUTLIVES_PAGE
      // Several at once may be too much to outlive the page: then an ordinary request will do.
      const res = small ? await post(true).catch((err) => (err?.name === 'TimeoutError' ? Promise.reject(err) : post(false))) : await post(false)
      status = res.status
      reply = await res.json()
    } catch {
      setStatus('offline')
      throw coded('OFFLINE', 'the home server cannot be reached.')
    }
    if (reply?.error) {
      const { code, message } = reply.error
      if (code === 'SIGNED_OUT') {
        // Only if it is still the refused key: another tab may have signed in meanwhile.
        if (secret && key.read() === secret) key.clear()
        setStatus('signed-out')
        throw coded(code, 'you are signed out of the home server.')
      }
      setStatus('ok')
      throw coded(code, message)
    }
    if (status !== 200) {
      setStatus('offline')
      throw coded('OFFLINE', 'the home server cannot be reached.')
    }
    return reply
  }

  const call = async (name, args, options) => {
    if (!key.read()) {
      setStatus('signed-out')
      throw coded('SIGNED_OUT', 'you are signed out of the home server.')
    }
    const reply = await send(`store/${name}`, args, options)
    setStatus('ok')
    if (reply.change) ownChange(reply.change)
    return reply
  }
  const value = async (name, args, options) => (await call(name, args, options)).value

  // A save without a reply may have gone through. By note id: `base`, the revision the caller
  // still builds on; `rev`, the one the server is known to have; `sent`, the save in doubt.
  const doubts = new Map()
  const sendNote = (note, options) => value('putNote', [note, options ?? {}], { outlive: true })
  // Newer text would clash with our own save in doubt, so that one is settled first: sent again,
  // it is taken as saved, unless another device saved since.
  const putNote = async (note, options) => {
    const base = note.rev ?? 0
    let doubt = doubts.get(note.id)
    if (doubt && doubt.base !== base) {
      doubts.delete(note.id)
      doubt = undefined
    }
    let rev = doubt?.rev ?? base
    const giveUp = (err) => {
      if (err.code === 'CONFLICT' || (rev === base && !isAway(err))) doubts.delete(note.id)
      throw err
    }
    if (doubt?.sent && ['vaultId', 'path', 'body'].some((field) => doubt.sent.note[field] !== note[field])) {
      const { sent } = doubt
      try {
        rev = (await sendNote({ ...sent.note, rev }, sent.options)).rev
      } catch (err) {
        // Refused for another reason, such as a taken name: it never went through.
        if (isAway(err) || err.code === 'CONFLICT') giveUp(err)
      }
      doubts.set(note.id, { base, rev, sent: null })
    }
    try {
      const saved = await sendNote({ ...note, rev }, options)
      doubts.delete(note.id)
      return saved
    } catch (err) {
      if (err.code === 'OFFLINE') doubts.set(note.id, { base, rev, sent: { note, options } })
      return giveUp(err)
    }
  }

  return {
    kind: 'server',

    async signIn(password) {
      const { key: secret } = await send('sign-in', { password })
      key.write(secret)
      setStatus('ok')
    },
    async signOut() {
      // Forgotten here even when the server cannot be told.
      await send('sign-out', {}).catch(() => {})
      key.clear()
    },
    onStatus(fn) {
      listeners.add(fn)
      fn(status)
      return () => listeners.delete(fn)
    },

    watch({ onVault = () => {}, onVaults = () => {}, onInfo = () => {} }) {
      let stopped = false
      let timer
      const look = async () => {
        clearTimeout(timer)
        if (stopped) return
        if (globalThis.document?.visibilityState !== 'hidden' && key.read()) {
          try {
            const now = await value('changes', [])
            if (stopped) return
            onInfo({ backupFailed: now.backupFailed })
            if (seen.has(VAULTS) && seen.get(VAULTS) < now.vaults) onVaults()
            for (const [id, n] of Object.entries(now.byVault)) {
              if (seen.has(`vault:${id}`) && seen.get(`vault:${id}`) < n) onVault(id)
            }
          } catch {
            // The status says so; look again later.
          }
        }
        clearTimeout(timer)
        if (!stopped) timer = setTimeout(look, pollMs)
      }
      const onVisible = () => {
        if (document.visibilityState === 'visible') look()
      }
      // Back after being away: look at once.
      const onOk = (next) => {
        if (next === 'ok') look()
      }
      listeners.add(onOk)
      globalThis.document?.addEventListener('visibilitychange', onVisible)
      timer = setTimeout(look, pollMs)
      return () => {
        stopped = true
        clearTimeout(timer)
        listeners.delete(onOk)
        globalThis.document?.removeEventListener('visibilitychange', onVisible)
      }
    },

    listVaults: () => readAs(VAULTS, () => call('listVaults', [])),
    // With its id, so asking twice makes one vault.
    createVault: (vault) => value('createVault', [vault]),
    renameVault: (id, name) => value('renameVault', [id, name]),
    deleteVault: (id) => value('deleteVault', [id]),
    async listNotes(vaultId) {
      return (await readAs(`vault:${vaultId}`, () => call('listNotes', [vaultId]))).sort(byPath)
    },
    getNote: (id) => value('getNote', [id]),
    putNote,
    deleteNote: (id) => value('deleteNote', [id]),
    listTrash: (vaultId) => value('listTrash', [vaultId]),
    restoreNote: (entryId) => value('restoreNote', [entryId]),
    deleteFromTrash: (entryIds) => value('deleteFromTrash', [entryIds]),
    listVersions: (noteId) => value('listVersions', [noteId]),
    clearVersions: (noteId) => value('clearVersions', [noteId]),
    expireVersions: (cutoff) => value('expireVersions', [cutoff]),
    putImage: ({ vaultId, name, type, data }) => value('putImage', [{ vaultId, name, type, data: toBase64(data) }], { timeout: IMAGE_TIMEOUT_MS }),
    async getImage(vaultId, name) {
      const image = await value('getImage', [vaultId, name], { timeout: IMAGE_TIMEOUT_MS })
      return image ? { ...image, data: fromBase64(image.data) } : null
    },
    listImageNames: (vaultId) => value('listImageNames', [vaultId]),
    deleteImages: (vaultId, names) => value('deleteImages', [vaultId, names]),
    getMeta: (name) => value('getMeta', [name]),
    setMeta: (name, data) => value('setMeta', [name, data]),
  }
}
