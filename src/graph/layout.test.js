import { describe, expect, it } from 'vitest'
import { layoutGraph } from './layout.js'

const node = (id, degree = 0) => ({ id, title: id, path: `${id}.md`, degree })
const OPTS = { width: 1000, height: 700 }
const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y)
const inBounds = (p, { width, height }) =>
  Number.isFinite(p.x) && Number.isFinite(p.y) && p.x >= 0 && p.x <= width && p.y >= 0 && p.y <= height

function linkedGraph(count, edgeCount) {
  const nodes = Array.from({ length: count }, (_, i) => node(`n${i}`, 1))
  const edges = []
  for (let i = 0; edges.length < edgeCount; i++) {
    const a = i % count
    const b = (a * 7 + 13 + Math.floor(i / count)) % count
    if (a !== b) edges.push({ source: `n${Math.min(a, b)}`, target: `n${Math.max(a, b)}` })
  }
  return { nodes, edges }
}

describe('layoutGraph', () => {
  it('is deterministic for the same input and seed', () => {
    const graph = linkedGraph(40, 60)
    expect(layoutGraph(graph, OPTS)).toEqual(layoutGraph(graph, OPTS))
  })

  it('differs for another seed', () => {
    const graph = linkedGraph(40, 60)
    expect(layoutGraph(graph, { ...OPTS, seed: 2 })).not.toEqual(layoutGraph(graph, OPTS))
  })

  it('returns an empty map for no nodes', () => {
    expect(layoutGraph({ nodes: [], edges: [] }, OPTS).size).toBe(0)
  })

  it('places a single node inside the bounds', () => {
    const map = layoutGraph({ nodes: [node('a')], edges: [] }, OPTS)
    expect(inBounds(map.get('a'), OPTS)).toBe(true)
  })

  it('lays isolated nodes evenly along the bottom edge', () => {
    const nodes = ['a', 'b', 'c', 'd'].map((id) => node(id))
    const map = layoutGraph({ nodes, edges: [] }, OPTS)
    const xs = nodes.map((n) => map.get(n.id).x)
    expect(nodes.every((n) => map.get(n.id).y === 680)).toBe(true)
    expect(new Set(xs).size).toBe(4)
    const gaps = xs.slice(1).map((x, i) => x - xs[i])
    expect(Math.max(...gaps) - Math.min(...gaps)).toBeCloseTo(0)
  })

  it('wraps many isolated nodes into spaced rows that stay clear of linked nodes', () => {
    const orphans = Array.from({ length: 300 }, (_, i) => node(`o${i}`))
    const linked = [node('a', 1), node('b', 1)]
    const graph = { nodes: [...linked, ...orphans], edges: [{ source: 'a', target: 'b' }] }
    const map = layoutGraph(graph, OPTS)
    const pts = orphans.map((n) => map.get(n.id))
    for (const p of map.values()) expect(inBounds(p, OPTS)).toBe(true)
    for (let i = 0; i < pts.length; i++) {
      for (let j = i + 1; j < pts.length; j++) expect(dist(pts[i], pts[j])).toBeGreaterThanOrEqual(12 - 1e-9)
    }
    const top = Math.min(...pts.map((p) => p.y))
    expect(top).toBeLessThan(680)
    expect(Math.max(map.get('a').y, map.get('b').y)).toBeLessThanOrEqual(top - 12)
    expect(layoutGraph(graph, OPTS)).toEqual(map)
  })

  it('mixes linked and isolated nodes without leaving the bounds', () => {
    const nodes = [node('a', 1), node('b', 1), node('c')]
    const map = layoutGraph({ nodes, edges: [{ source: 'a', target: 'b' }] }, OPTS)
    expect(map.get('c').y).toBe(680)
    for (const p of map.values()) expect(inBounds(p, OPTS)).toBe(true)
  })

  it('handles 1500 nodes and 2000 edges quickly with finite in-bounds positions', () => {
    const graph = linkedGraph(1500, 2000)
    const start = performance.now()
    const map = layoutGraph(graph, OPTS)
    expect(performance.now() - start).toBeLessThan(1500)
    expect(map.size).toBe(1500)
    for (const p of map.values()) expect(inBounds(p, OPTS)).toBe(true)
  })

  it('pulls linked nodes closer than unlinked ones', () => {
    const nodes = Array.from({ length: 12 }, (_, i) => node(`n${i}`, 1))
    const edges = Array.from({ length: 6 }, (_, i) => ({ source: `n${2 * i}`, target: `n${2 * i + 1}` }))
    const map = layoutGraph({ nodes, edges }, OPTS)
    const linked = edges.map((e) => dist(map.get(e.source), map.get(e.target)))
    const unlinked = []
    for (let i = 0; i < 12; i++) {
      for (let j = i + 1; j < 12; j++) {
        if (!(j === i + 1 && i % 2 === 0)) unlinked.push(dist(map.get(`n${i}`), map.get(`n${j}`)))
      }
    }
    const mean = (xs) => xs.reduce((s, x) => s + x, 0) / xs.length
    expect(mean(linked)).toBeLessThan(mean(unlinked))
  })
})
