import { Buffer } from 'node:buffer'
import { readFileSync } from 'node:fs'
import { createPasskeys, PasskeyError } from './passkeys.js'

const MAX_BODY = 32 * 1024
const MAX_RESULTS = 200

// No Strict-Transport-Security: it would cover the whole name, for a test.
const HEADERS = {
  'Content-Security-Policy': "default-src 'none'; script-src 'self'; style-src 'self'; connect-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
  'X-Frame-Options': 'DENY',
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'strict-origin-when-cross-origin',
  'Permissions-Policy': 'camera=(), microphone=(), geolocation=()',
  'Cache-Control': 'no-store',
}

const file = (name, type) => ({ type, body: readFileSync(new URL(`./public/${name}`, import.meta.url)) })

// eslint-disable-next-line no-control-regex
const line = (value, max) => String(value ?? '').replace(/[\u0000-\u001f\u007f-\u009f\u2028\u2029]+/g, ' ').trim().slice(0, max)

async function readJson(req) {
  const chunks = []
  let size = 0
  for await (const chunk of req) {
    size += chunk.length
    if (size > MAX_BODY) throw new PasskeyError('too much data')
    chunks.push(chunk)
  }
  try {
    const value = JSON.parse(Buffer.concat(chunks).toString('utf8'))
    if (value && typeof value === 'object') return value
  } catch {
    // told below
  }
  throw new PasskeyError('the request could not be read')
}

/** The request handler for the test page. `origin` is the one address passkeys are made for. */
export function createApp({ origin, log = () => {}, now = Date.now }) {
  const files = {
    '/': file('index.html', 'text/html; charset=utf-8'),
    '/page.js': file('page.js', 'text/javascript; charset=utf-8'),
    '/style.css': file('style.css', 'text/css; charset=utf-8'),
  }
  const host = new URL(origin).host
  const passkeys = createPasskeys({ origin, now })
  const results = []

  const record = (body, req, action, ok, detail) => {
    const result = {
      at: new Date(now()).toISOString(),
      device: line(body.device, 60) || 'Unnamed device',
      browser: line(req.headers['user-agent'], 200),
      noWarning: body.noWarning === true,
      action,
      ok,
      detail: line(detail, 300),
    }
    results.push(result)
    if (results.length > MAX_RESULTS) results.shift()
    log(JSON.stringify(result))
  }

  const attempt = (body, req, action, check) => {
    try {
      const { syncable, synced } = check(body)
      const kind = synced ? 'synced passkey' : syncable ? 'can be synced, not yet' : 'not synced'
      // As the browser reports it: 'platform' is this device, 'cross-platform' another one.
      const where = { platform: 'on this device', 'cross-platform': 'needed a phone or security key' }
      const detail = Object.hasOwn(where, body.attachment ?? '') ? `${kind}, ${where[body.attachment]}` : kind
      record(body, req, action, true, detail)
      return { ok: true, detail }
    } catch (err) {
      if (!(err instanceof PasskeyError)) throw err
      record(body, req, action, false, `Server: ${err.message}`)
      return { ok: false, detail: err.message }
    }
  }
  const signInName = (body) => (body.reopened === true ? 'sign in after reopening' : 'sign in')

  const posts = {
    '/passkey/create/options': () => passkeys.createOptions(),
    '/passkey/create': (body, req) => attempt(body, req, 'create', passkeys.create),
    '/passkey/sign-in/options': () => passkeys.signInOptions(),
    '/passkey/sign-in': (body, req) => attempt(body, req, signInName(body), passkeys.signIn),
    // What the browser itself refused never reaches the checks above.
    '/failed': (body, req) => {
      record(body, req, body.action === 'create' ? 'create' : signInName(body), false, `Browser: ${line(body.error, 250)}`)
      return { ok: true }
    },
  }

  return async (req, res) => {
    const send = (status, type, body) => {
      res.writeHead(status, { ...HEADERS, 'Content-Type': type })
      res.end(body)
    }
    const json = (status, value) => send(status, 'application/json; charset=utf-8', JSON.stringify(value))
    try {
      if (req.headers.host !== host) return send(421, 'text/plain; charset=utf-8', `Open ${origin} instead.\n`)
      const path = req.url.split('?')[0]
      if (req.method === 'GET') {
        if (path === '/results') return json(200, results)
        const found = Object.hasOwn(files, path) ? files[path] : null
        return found ? send(200, found.type, found.body) : send(404, 'text/plain; charset=utf-8', 'Not found\n')
      }
      if (req.method !== 'POST' || !Object.hasOwn(posts, path)) return json(404, { error: 'not found' })
      if (req.headers.origin !== origin) return json(403, { error: 'wrong address' })
      return json(200, posts[path](await readJson(req), req))
    } catch (err) {
      if (err instanceof PasskeyError) return json(400, { error: err.message })
      log(`error: ${err?.message}`)
      return json(500, { error: 'server error' })
    }
  }
}
