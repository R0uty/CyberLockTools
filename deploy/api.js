// The requests of the app's server store (src/vault/serverStore.js):
//   POST /api/sign-in { password } → { key };  POST /api/sign-out
//   POST /api/store/<call> [arguments] → { value, change?, at? }
// Errors are { error: { code, message } }. Everything but signing in needs `Authorization: Bearer <key>`.
import { Buffer } from 'node:buffer'
import { gzipSync } from 'node:zlib'
import { createSignIn } from './password.js'

const MAX_BODY = 15 * 1024 * 1024
// Read before anyone has signed in.
const MAX_SIGN_IN = 8 * 1024
const STATUS = {
  SIGNED_OUT: 401, WRONG_PASSWORD: 403, TOO_MANY: 429, NOT_SET_UP: 409, CONFLICT: 409, PATH_TAKEN: 409, VAULT_GONE: 410, BAD_REQUEST: 400, TOO_LARGE: 413,
}
const coded = (code, message) => Object.assign(new Error(message), { code })

async function readJson(req, limit = MAX_BODY) {
  // Another site's page cannot send this type without asking first, and it is never allowed.
  if (!/^application\/json\b/.test(req.headers['content-type'] ?? '')) throw coded('BAD_REQUEST', 'JSON only')
  const parts = []
  let size = 0
  for await (const part of req) {
    size += part.length
    if (size > limit) throw coded('TOO_LARGE', 'This is too large to save (over 15 MB).')
    parts.push(part)
  }
  try {
    return JSON.parse(Buffer.concat(parts).toString('utf8'))
  } catch {
    throw coded('BAD_REQUEST', 'This is not JSON')
  }
}

export function createApi(db, { headers = {}, log = console.error, now } = {}) {
  const sessions = createSignIn(db, { now })
  const answer = async (req) => {
    if (req.method !== 'POST') throw coded('BAD_REQUEST', 'POST only')
    const path = req.url.split('?')[0]
    if (path === '/api/sign-in') return { key: await sessions.signIn((await readJson(req, MAX_SIGN_IN))?.password, req.socket.remoteAddress) }
    const key = /^Bearer (\S+)$/.exec(req.headers.authorization ?? '')?.[1]
    if (!sessions.signedIn(key)) throw coded('SIGNED_OUT', 'You are signed out of the home server.')
    if (path === '/api/sign-out') {
      sessions.signOut(key)
      return {}
    }
    const call = /^\/api\/store\/([A-Za-z]+)$/.exec(path)?.[1]
    if (!call || !db.has(call)) throw coded('BAD_REQUEST', 'Unknown request')
    const args = await readJson(req)
    if (!Array.isArray(args)) throw coded('BAD_REQUEST', 'Arguments are missing')
    return db.call(call, args)
  }

  return async (req, res) => {
    let status = 200
    let body
    try {
      body = await answer(req)
    } catch (err) {
      status = STATUS[err.code] ?? 500
      // Never the request itself: it may hold the password or a note.
      if (status === 500) log(`Request failed: ${req.url.split('?')[0]}: ${err.message}`)
      body = { error: { code: STATUS[err.code] ? err.code : 'FAILED', message: err.message } }
    }
    if (res.destroyed) return
    let data = Buffer.from(JSON.stringify(body))
    const packed = data.length > 1024 && /\bgzip\b/.test(req.headers['accept-encoding'] ?? '')
    if (packed) data = gzipSync(data, { level: 1 })
    res.writeHead(status, {
      ...headers,
      'Content-Type': 'application/json; charset=utf-8',
      'Content-Length': data.length,
      'Cache-Control': 'no-store',
      ...(packed ? { 'Content-Encoding': 'gzip' } : {}),
      // The rest of a refused upload is not read.
      ...(req.complete ? {} : { Connection: 'close' }),
    })
    res.end(data)
  }
}
