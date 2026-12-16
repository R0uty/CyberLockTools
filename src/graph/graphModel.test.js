import { describe, expect, it } from 'vitest'
import { createNote } from '../vault/note.js'
import { buildGraph, capNodes, graphSignature, neighborhood } from './graphModel.js'

const mk = (name, body = '') => createNote({ vaultId: 'v', path: `${name}.md`, body, id: name })

const chain = () => buildGraph([mk('A', '[[B]]'), mk('B', '[[C]]'), mk('C', '[[D]]'), mk('D')])

describe('buildGraph', () => {
  it('dedupes edges, drops self and unresolved links, and counts distinct neighbours', () => {
    const graph = buildGraph([
      mk('A', '[[B]] [[B]] [[A]] [[Missing]]'),
      mk('B', '[[A]]'),
      mk('C'),
    ])
    expect(graph.edges).toEqual([{ source: 'A', target: 'B' }])
    expect(graph.nodes).toEqual([
      { id: 'A', title: 'A', path: 'A.md', degree: 1 },
      { id: 'B', title: 'B', path: 'B.md', degree: 1 },
      { id: 'C', title: 'C', path: 'C.md', degree: 0 },
    ])
  })

  it('orders each edge so source < target and keeps notes order for nodes', () => {
    const graph = buildGraph([mk('Z', '[[A]]'), mk('A')])
    expect(graph.nodes.map((n) => n.id)).toEqual(['Z', 'A'])
    expect(graph.edges).toEqual([{ source: 'A', target: 'Z' }])
  })

  it('handles no notes', () => {
    expect(buildGraph([])).toEqual({ nodes: [], edges: [] })
  })
})

describe('neighborhood', () => {
  it('walks depth hops from the focus', () => {
    expect([...neighborhood(chain(), 'A')].sort()).toEqual(['A', 'B', 'C'])
    expect([...neighborhood(chain(), 'A', 1)].sort()).toEqual(['A', 'B'])
  })

  it('is empty for an unknown id', () => {
    expect(neighborhood(chain(), 'nope').size).toBe(0)
  })
})

describe('graphSignature', () => {
  it('ignores body edits that keep the links and changes when a link is added', () => {
    const base = graphSignature(buildGraph([mk('A', '[[B]]'), mk('B')]))
    expect(graphSignature(buildGraph([mk('A', 'other [[B]] text'), mk('B')]))).toBe(base)
    expect(graphSignature(buildGraph([mk('A', '[[B]]'), mk('B', '[[A]] [[C]]'), mk('C')]))).not.toBe(base)
    expect(graphSignature(buildGraph([mk('A'), mk('B')]))).not.toBe(base)
  })
})

describe('capNodes', () => {
  it('leaves a small graph alone', () => {
    const graph = chain()
    expect(capNodes(graph)).toEqual({ graph, total: 4, capped: false })
  })

  it('keeps the highest-degree nodes and only the edges between them', () => {
    const notes = [mk('hub', '[[n1]] [[n2]]')]
    for (let i = 0; i < 3000; i++) notes.push(mk(`n${i}`))
    const result = capNodes(buildGraph(notes))
    expect(result.capped).toBe(true)
    expect(result.total).toBe(3001)
    expect(result.graph.nodes).toHaveLength(1500)
    const ids = new Set(result.graph.nodes.map((n) => n.id))
    expect(ids.has('hub')).toBe(true)
    expect(ids.has('n1') && ids.has('n2')).toBe(true)
    expect(result.graph.edges.every((e) => ids.has(e.source) && ids.has(e.target))).toBe(true)
  })

  it('drops edges to removed nodes and recomputes degree', () => {
    const graph = buildGraph([mk('A', '[[B]] [[C]]'), mk('B', '[[A]]'), mk('C')])
    const result = capNodes(graph, 2)
    expect(result.graph.nodes.map((n) => n.id)).toEqual(['A', 'B'])
    expect(result.graph.edges).toEqual([{ source: 'A', target: 'B' }])
    expect(result.graph.nodes.map((n) => n.degree)).toEqual([1, 1])
  })
})
