// Saved-block adapters, keyed by tool slug and loaded on demand. An adapter is
// { slug,
//   fields: [{ name, label, kind: 'text' | 'textarea' | 'select' | 'checkbox' | 'number', options?, secret? }],
//   defaults,
//   run(input) → { output } | { error } | Promise of either,
//   Preview? — a component ({ input, output }) shown under the output; it may be React.lazy }.
// A `secret: true` field is never written to the note; its default is ''.

// One import() per adapter file, so each adapter is its own chunk.
export const ADAPTER_LOADERS = {
  jwt: () => import('./adapters/jwt.js'),
  json: () => import('./adapters/json.js'),
  base64: () => import('./adapters/base64.js'),
  url: () => import('./adapters/url.js'),
  timestamp: () => import('./adapters/timestamp.js'),
  revshell: () => import('./adapters/revshell.js'),
  rot: () => import('./adapters/rot.js'),
  'html-entities': () => import('./adapters/html-entities.js'),
  hash: () => import('./adapters/hash.js'),
  'jwt-encode': () => import('./adapters/jwt-encode.js'),
  'number-base': () => import('./adapters/number-base.js'),
  color: () => import('./adapters/color.js'),
  dsl: () => import('./adapters/dsl.js'),
  yaml: () => import('./adapters/yaml.js'),
  markdown: () => import('./adapters/markdown.js'),
  xml: () => import('./adapters/xml.js'),
  'sql-format': () => import('./adapters/sql-format.js'),
  csv: () => import('./adapters/csv.js'),
  css: () => import('./adapters/css.js'),
  uuid: () => import('./adapters/uuid.js'),
  password: () => import('./adapters/password.js'),
  qr: () => import('./adapters/qr.js'),
  cron: () => import('./adapters/cron.js'),
  regex: () => import('./adapters/regex.js'),
  diff: () => import('./adapters/diff.js'),
  subnet: () => import('./adapters/subnet.js'),
  'http-headers': () => import('./adapters/http-headers.js'),
  csp: () => import('./adapters/csp.js'),
  cors: () => import('./adapters/cors.js'),
  xxe: () => import('./adapters/xxe.js'),
  xss: () => import('./adapters/xss.js'),
  sqli: () => import('./adapters/sqli.js'),
  nosqli: () => import('./adapters/nosqli.js'),
  graphql: () => import('./adapters/graphql.js'),
  ssti: () => import('./adapters/ssti.js'),
  hpp: () => import('./adapters/hpp.js'),
  ssrf: () => import('./adapters/ssrf.js'),
  cmdi: () => import('./adapters/cmdi.js'),
  ldapi: () => import('./adapters/ldapi.js'),
  'path-traversal': () => import('./adapters/path-traversal.js'),
}

let override = null
const loaded = new Map()
const pending = new Map()

// Test hook: a map replaces the registry and its adapters count as loaded; null restores the registry.
export function setAdapters(adapters) {
  override = adapters
  loaded.clear()
  pending.clear()
}

export function hasAdapter(slug) {
  return Object.hasOwn(override ?? ADAPTER_LOADERS, slug)
}

// The adapter if it is available without waiting, otherwise null.
export function adapterFor(slug) {
  if (override) return Object.hasOwn(override, slug) ? override[slug] : null
  return loaded.get(slug) ?? null
}

// Resolves to the adapter, or null when the slug has none. Rejects only if the chunk fails to load;
// a failed load is not cached, so a later call retries.
export function loadAdapter(slug) {
  if (override || !hasAdapter(slug)) return Promise.resolve(adapterFor(slug))
  if (!pending.has(slug)) {
    const promise = ADAPTER_LOADERS[slug]().then(
      (module) => {
        // setAdapters may have reset the cache while this load was in flight.
        if (pending.get(slug) === promise) loaded.set(slug, module.default)
        return module.default
      },
      (err) => {
        if (pending.get(slug) === promise) pending.delete(slug)
        throw err
      },
    )
    pending.set(slug, promise)
  }
  return pending.get(slug)
}
