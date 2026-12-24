import { describe, expect, it } from 'vitest'
import { expectFast } from '../test/timing.js'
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

  it('lays all-orphan nodes as a centred, evenly spaced block', () => {
    const nodes = Array.from({ length: 4 }, (_, i) => node(`o${i}`))
    const map = layoutGraph({ nodes, edges: [] }, OPTS)
    const pts = nodes.map((n) => map.get(n.id))
    expect(new Set(pts.map((p) => p.x)).size).toBeGreaterThan(1)
    for (const p of pts) expect(inBounds(p, OPTS)).toBe(true)
    const cx = pts.reduce((s, p) => s + p.x, 0) / pts.length
    const cy = pts.reduce((s, p) => s + p.y, 0) / pts.length
    expect(Math.abs(cx - 500)).toBeLessThan(5)
    expect(Math.abs(cy - 350)).toBeLessThan(5)
  })

  it('keeps many all-orphan nodes spaced, squarish and in bounds', () => {
    const nodes = Array.from({ length: 400 }, (_, i) => node(`o${i}`))
    const map = layoutGraph({ nodes, edges: [] }, OPTS)
    const pts = nodes.map((n) => map.get(n.id))
    for (const p of pts) expect(inBounds(p, OPTS)).toBe(true)
    for (let i = 0; i < pts.length; i++) {
      for (let j = i + 1; j < pts.length; j++) expect(dist(pts[i], pts[j])).toBeGreaterThanOrEqual(12 - 1e-9)
    }
    const w = Math.max(...pts.map((p) => p.x)) - Math.min(...pts.map((p) => p.x))
    const h = Math.max(...pts.map((p) => p.y)) - Math.min(...pts.map((p) => p.y))
    expect(Math.max(w, h) / Math.min(w, h)).toBeLessThan(3)
  })

  it('places orphans in a band just below the linked group, not at the canvas bottom', () => {
    const nodes = [node('a', 1), node('b', 1), node('c', 1), node('d', 1), node('o')]
    const edges = [
      { source: 'a', target: 'b' },
      { source: 'b', target: 'c' },
      { source: 'c', target: 'd' },
    ]
    const map = layoutGraph({ nodes, edges }, OPTS)
    const linkedYs = ['a', 'b', 'c', 'd'].map((id) => map.get(id).y)
    const o = map.get('o')
    const bottom = Math.max(...linkedYs)
    expect(o.y - bottom).toBeGreaterThanOrEqual(20)
    expect(o.y - bottom).toBeLessThanOrEqual(60)
    expect(o.y).toBeLessThan(600)
    for (const p of map.values()) expect(inBounds(p, OPTS)).toBe(true)
  })

  it('wraps many orphans into spaced rows below and clear of the linked group', () => {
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
    expect(Math.max(map.get('a').y, map.get('b').y)).toBeLessThanOrEqual(top - 20)
    for (const id of ['a', 'b']) {
      for (const p of pts) expect(dist(map.get(id), p)).toBeGreaterThanOrEqual(20)
    }
    expect(layoutGraph(graph, OPTS)).toEqual(map)
  })

  it('still fits when a big linked group and thousands of orphans share the canvas', () => {
    const linked = linkedGraph(200, 300)
    const orphans = Array.from({ length: 2000 }, (_, i) => node(`o${i}`))
    const map = layoutGraph({ nodes: [...linked.nodes, ...orphans], edges: linked.edges }, OPTS)
    for (const p of map.values()) expect(inBounds(p, OPTS)).toBe(true)
    const linkedBottom = Math.max(...linked.nodes.map((n) => map.get(n.id).y))
    const orphanTop = Math.min(...orphans.map((n) => map.get(n.id).y))
    expect(orphanTop - linkedBottom).toBeGreaterThanOrEqual(20 - 1e-9)
  })

  it('keeps every orphan apart when the linked group sits near a canvas edge', () => {
    // A narrow canvas and many seeds: some groups land well off centre. Few enough notes that
    // they are spread wider than the minimum spacing.
    const orphans = Array.from({ length: 15 }, (_, i) => node(`o${i}`))
    const graph = { nodes: [node('a', 1), node('b', 1), ...orphans], edges: [{ source: 'a', target: 'b' }] }
    for (let seed = 1; seed <= 30; seed++) {
      const map = layoutGraph(graph, { width: 420, height: 700, seed, ticks: 5 })
      const spots = new Set(orphans.map((n) => `${map.get(n.id).x.toFixed(3)},${map.get(n.id).y.toFixed(3)}`))
      expect(spots.size).toBe(15)
    }
  })

  it.each([3600, 4900, 12000])('keeps %i unlinked notes in bounds, each in its own place', (count) => {
    const nodes = Array.from({ length: count }, (_, i) => node(`o${i}`))
    for (const graph of [
      { nodes, edges: [] },
      { nodes: [node('a', 1), node('b', 1), ...nodes], edges: [{ source: 'a', target: 'b' }] },
    ]) {
      const map = layoutGraph(graph, { ...OPTS, ticks: 20 })
      const spots = new Set()
      for (const n of nodes) {
        const p = map.get(n.id)
        if (!inBounds(p, OPTS)) throw new Error(`${n.id} is out of bounds`)
        spots.add(`${p.x.toFixed(3)},${p.y.toFixed(3)}`)
      }
      expect(spots.size).toBe(count)
    }
  })

  it('handles 1500 nodes and 2000 edges quickly with finite in-bounds positions', () => {
    const graph = linkedGraph(1500, 2000)
    const start = performance.now()
    const map = layoutGraph(graph, OPTS)
    expectFast(performance.now() - start, 1500)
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
