import { parseLinks, resolveLink } from '../vault/links.js'
import { titleFromPath } from '../vault/note.js'

const DEFAULT_MAX_NODES = 1500

// Undirected graph of the notes: one node per note, one edge per linked pair. Links resolve
// exactly as buildBacklinks resolves them; self-links and unresolved links are dropped.
export function buildGraph(notes) {
  const neighbours = new Map(notes.map((note) => [note.id, new Set()]))
  const edges = []
  const seen = new Set()
  for (const note of notes) {
    for (const link of parseLinks(note.body)) {
      const target = resolveLink(link.target, notes)
      if (!target || target.id === note.id) continue
      const [source, other] = note.id < target.id ? [note.id, target.id] : [target.id, note.id]
      const key = `${source}\u0000${other}`
      if (seen.has(key)) continue
      seen.add(key)
      edges.push({ source, target: other })
      neighbours.get(source).add(other)
      neighbours.get(other).add(source)
    }
  }
  const nodes = notes.map((note) => ({
    id: note.id,
    title: titleFromPath(note.path),
    path: note.path,
    degree: neighbours.get(note.id).size,
  }))
  return { nodes, edges }
}

// The focus plus every id within `depth` hops. Empty when the focus is not a node.
export function neighborhood(graph, focusId, depth = 2) {
  if (!graph.nodes.some((node) => node.id === focusId)) return new Set()
  const adjacent = new Map()
  for (const { source, target } of graph.edges) {
    if (!adjacent.has(source)) adjacent.set(source, [])
    if (!adjacent.has(target)) adjacent.set(target, [])
    adjacent.get(source).push(target)
    adjacent.get(target).push(source)
  }
  const reached = new Set([focusId])
  let frontier = [focusId]
  for (let hop = 0; hop < depth && frontier.length > 0; hop++) {
    const next = []
    for (const id of frontier) {
      for (const other of adjacent.get(id) ?? []) {
        if (reached.has(other)) continue
        reached.add(other)
        next.push(other)
      }
    }
    frontier = next
  }
  return reached
}

// Stable key of the structure only (node ids and edges), so titles and bodies don't
// invalidate a memoised layout.
export function graphSignature(graph) {
  const nodes = graph.nodes.map((node) => node.id).join('\u0001')
  const edges = graph.edges.map((edge) => `${edge.source}\u0000${edge.target}`).join('\u0001')
  return `${nodes}\u0002${edges}`
}

// Keeps the `max` highest-degree nodes (ties in notes order) and the edges between them.
// Degrees are recomputed so a kept node never claims neighbours that were dropped.
export function capNodes(graph, max = DEFAULT_MAX_NODES) {
  const total = graph.nodes.length
  if (total <= max) return { graph, total, capped: false }
  const ranked = graph.nodes
    .map((node, index) => ({ node, index }))
    .sort((a, b) => b.node.degree - a.node.degree || a.index - b.index)
    .slice(0, max)
  const keep = new Set(ranked.map(({ node }) => node.id))
  const edges = graph.edges.filter((edge) => keep.has(edge.source) && keep.has(edge.target))
  const degree = new Map()
  for (const { source, target } of edges) {
    degree.set(source, (degree.get(source) ?? 0) + 1)
    degree.set(target, (degree.get(target) ?? 0) + 1)
  }
  const nodes = graph.nodes
    .filter((node) => keep.has(node.id))
    .map((node) => ({ ...node, degree: degree.get(node.id) ?? 0 }))
  return { graph: { nodes, edges }, total, capped: true }
}
