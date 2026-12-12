// Saved-block adapters, keyed by tool slug. An adapter is
// { slug, fields: [{ name, label, kind: 'text' | 'textarea' | 'select', options? }],
//   defaults, run(input) → { output } | { error } }.
import jwt from './adapters/jwt.js'
import json from './adapters/json.js'
import base64 from './adapters/base64.js'
import url from './adapters/url.js'
import timestamp from './adapters/timestamp.js'
import revshell from './adapters/revshell.js'

export let ADAPTERS = { jwt, json, base64, url, timestamp, revshell }

// Test hook: replace the registry.
export function setAdapters(adapters) {
  ADAPTERS = adapters
}

export function adapterFor(slug) {
  return Object.hasOwn(ADAPTERS, slug) ? ADAPTERS[slug] : null
}
