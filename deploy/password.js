// The one password for the notes on this server, and the keys of browsers signed in with it.
import { Buffer } from 'node:buffer'
import { createHash, randomBytes, scrypt, timingSafeEqual } from 'node:crypto'
import { promisify } from 'node:util'

export const MIN_LENGTH = 12
const MAX_LENGTH = 1000
const SESSION_DAYS = 30
const DAY_MS = 24 * 60 * 60 * 1000
// About 64 MB each time, so the server only ever does one at once.
const COST = { N: 2 ** 16, r: 8, p: 1 }
const FREE_TRIES = 5
const MAX_WAIT_MS = 60 * 1000
const MAX_QUEUE = 5

const derive = promisify(scrypt)
const hashPassword = (password, salt, { N, r, p }) => derive(password.normalize('NFC'), salt, 32, { N, r, p, maxmem: 256 * N * r })
const hashKey = (key) => createHash('sha256').update(key).digest('hex')
const coded = (code, message) => Object.assign(new Error(message), { code })

export const hasPassword = (db) => db.getSetting('password') !== null

/** Sets or changes the password, and signs every browser out. */
export async function setPassword(db, password, cost = COST) {
  if (password.length < MIN_LENGTH) throw new Error(`Use at least ${MIN_LENGTH} characters.`)
  if (password.length > MAX_LENGTH) throw new Error('This password is too long.')
  const salt = randomBytes(16)
  const hash = await hashPassword(password, salt, cost)
  db.setSetting('password', JSON.stringify({ ...cost, salt: salt.toString('base64'), hash: hash.toString('base64') }))
  db.dropSessions()
}

export function createSignIn(db, { now = Date.now } = {}) {
  // Wrong tries by address: `{ count, until }`.
  const tries = new Map()
  let last = Promise.resolve()
  let waiting = 0

  const check = async (password) => {
    const { salt, hash, ...cost } = JSON.parse(db.getSetting('password'))
    return timingSafeEqual(await hashPassword(password, Buffer.from(salt, 'base64'), cost), Buffer.from(hash, 'base64'))
  }
  const refuseEarly = (address) => {
    const wait = (tries.get(address)?.until ?? 0) - now()
    if (wait > 0) throw coded('TOO_MANY', `Too many tries. Wait ${Math.ceil(wait / 1000)} seconds.`)
  }

  return {
    /** Resolves to a new key for this browser. */
    async signIn(password, address) {
      if (!hasPassword(db)) throw coded('NOT_SET_UP', 'No password has been set on the server yet.')
      if (typeof password !== 'string' || password.length > MAX_LENGTH) throw coded('BAD_REQUEST', 'password is missing')
      refuseEarly(address)
      if (waiting >= MAX_QUEUE) throw coded('TOO_MANY', 'The server is busy. Try again in a moment.')
      waiting += 1
      const turn = last.then(async () => {
        refuseEarly(address)
        if (await check(password)) {
          tries.delete(address)
          const key = randomBytes(32).toString('base64url')
          db.dropSessions(now() - SESSION_DAYS * DAY_MS)
          db.addSession(hashKey(key))
          return key
        }
        const count = (tries.get(address)?.count ?? 0) + 1
        if (tries.size > 1000) tries.clear()
        tries.set(address, { count, until: count < FREE_TRIES ? 0 : now() + Math.min(MAX_WAIT_MS, 1000 * 2 ** (count - FREE_TRIES)) })
        throw coded('WRONG_PASSWORD', 'Wrong password.')
      }).finally(() => { waiting -= 1 })
      last = turn.catch(() => {})
      return turn
    },
    signedIn: (key) => Boolean(key) && db.useSession(hashKey(key), now() - SESSION_DAYS * DAY_MS),
    signOut: (key) => db.dropSession(hashKey(key)),
  }
}
