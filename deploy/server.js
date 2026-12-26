// Serves the built app on the home network, over plain HTTP. No dependencies; it stores nothing.
import process from 'node:process'
import { createServer } from 'node:http'
import { readFileSync, readdirSync } from 'node:fs'
import { extname, join, relative, sep } from 'node:path'
import { isIPv4 } from 'node:net'
import { pathToFileURL } from 'node:url'
import { gzipSync } from 'node:zlib'

const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.woff': 'font/woff',
  '.txt': 'text/plain; charset=utf-8',
}
const PACKED = new Set(['.html', '.js', '.css', '.json', '.svg', '.txt'])

/** Private, link-local and loopback addresses: the home network and this machine. */
export function isHomeAddress(address) {
  const ip = String(address ?? '').toLowerCase().replace(/^::ffff:(?=\d+\.)/, '')
  if (isIPv4(ip)) {
    const [a, b] = ip.split('.').map(Number)
    return a === 10 || a === 127 || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 169 && b === 254)
  }
  return ip === '::1' || /^f[cd][0-9a-f]{2}:/.test(ip) || /^fe[89ab][0-9a-f]:/.test(ip)
}

// Every file is read once, at start: a request can only name one of these.
function loadFiles(root) {
  const files = new Map()
  for (const entry of readdirSync(root, { recursive: true, withFileTypes: true })) {
    if (!entry.isFile()) continue
    const file = join(entry.parentPath, entry.name)
    const type = extname(entry.name).toLowerCase()
    const body = readFileSync(file)
    files.set(`/${relative(root, file).split(sep).join('/')}`, {
      body,
      packed: PACKED.has(type) ? gzipSync(body) : null,
      type: TYPES[type] ?? 'application/octet-stream',
    })
  }
  return files
}

export function createHandler(root) {
  const files = loadFiles(root)
  const index = files.get('/index.html')
  const policy = /http-equiv="Content-Security-Policy" content="([^"]+)"/.exec(index.body.toString('utf8'))?.[1]
  if (!policy) throw new Error('index.html has no Content-Security-Policy')
  // No Strict-Transport-Security: this address has no HTTPS.
  const headers = {
    'Content-Security-Policy': policy,
    'X-Frame-Options': 'DENY',
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'strict-origin-when-cross-origin',
    'Permissions-Policy': 'camera=(), microphone=(), geolocation=()',
  }
  const refuse = (res, status, text) => {
    res.writeHead(status, { ...headers, 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' })
    res.end(text)
  }
  return (req, res) => {
    if (!isHomeAddress(req.socket.remoteAddress)) return refuse(res, 403, 'Rootbook only answers the home network.\n')
    if (req.method !== 'GET' && req.method !== 'HEAD') return refuse(res, 405, 'Method not allowed\n')
    const path = req.url.split('?')[0]
    const file = path === '/' ? index : files.get(path)
    if (!file) return refuse(res, 404, 'Not found\n')
    const packed = file.packed && /\bgzip\b/.test(req.headers['accept-encoding'] ?? '')
    const body = packed ? file.packed : file.body
    res.writeHead(200, {
      ...headers,
      'Content-Type': file.type,
      'Content-Length': body.length,
      // Built files have their content's hash in the name; the rest must follow an update.
      'Cache-Control': path.startsWith('/assets/') ? 'public, max-age=31536000, immutable' : 'no-cache',
      ...(file.packed ? { Vary: 'Accept-Encoding' } : {}),
      ...(packed ? { 'Content-Encoding': 'gzip' } : {}),
    })
    res.end(req.method === 'HEAD' ? undefined : body)
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const port = Number(process.env.PORT ?? 3002)
  const server = createServer(createHandler(process.env.ROOT ?? '/app/dist'))
  server.listen(port, '0.0.0.0', () => console.log(`Rootbook is serving on port ${port}`))
  for (const signal of ['SIGTERM', 'SIGINT']) {
    process.on(signal, () => {
      server.close(() => process.exit(0))
      server.closeAllConnections()
    })
  }
}
