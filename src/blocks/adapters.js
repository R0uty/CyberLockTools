// Saved-block adapters, keyed by tool slug. An adapter is
// { slug, fields: [{ name, label, kind: 'text' | 'textarea' | 'select', options? }],
//   defaults, run(input) → { output } | { error } }.
// The pilot adapters are registered in Task 7.
export let ADAPTERS = {}

// Test hook: replace the registry.
export function setAdapters(adapters) {
  ADAPTERS = adapters
}

export function adapterFor(slug) {
  return Object.hasOwn(ADAPTERS, slug) ? ADAPTERS[slug] : null
}
