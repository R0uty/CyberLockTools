import { layoutGraph } from './layout.js'

const MAX_ENTRIES = 4
const cache = new Map()

// Keeps the last few layouts by link structure, so coming back to the Graph tab or flipping
// the scope does not run the simulation again.
export function getLayout(graph, signature, options) {
  const key = `${options.width}x${options.height}|${signature}`
  if (cache.has(key)) {
    const hit = cache.get(key)
    cache.delete(key)
    cache.set(key, hit)
    return hit
  }
  const positions = layoutGraph(graph, options)
  cache.set(key, positions)
  while (cache.size > MAX_ENTRIES) cache.delete(cache.keys().next().value)
  return positions
}

export function clearLayoutCache() {
  cache.clear()
}
