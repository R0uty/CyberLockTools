import React, { useEffect, useMemo, useRef, useState } from 'react'
import { buildGraph, capNodes, graphSignature, neighborhood } from './graphModel.js'
import { getLayout } from './layoutCache.js'
import '../styles/shell/shell.css'
import '../styles/shell/graph.css'

const WIDTH = 1000
const HEIGHT = 700
const MIN_WIDTH = WIDTH / 8
const MAX_WIDTH = WIDTH * 4
const BUTTON_STEP = 1.25
const WHEEL_STEP = 1.1
const DRAG_THRESHOLD = 3

const FULL_VIEW = { x: 0, y: 0, w: WIDTH, h: HEIGHT }

const MIN_FIT_WIDTH = 300
const FIT_PAD_X = 70
const FIT_PAD_Y = 45

const LABEL_PX = 13
// In a small window full-size labels would cover the drawing: they stop growing at this many units.
const MAX_LABEL_UNITS = 26

const radiusOf = (degree) => Math.min(14, 4 + 2 * Math.sqrt(degree))

// Zooms a viewBox by `factor` (>1 zooms in) keeping the point (fx, fy), given as fractions
// of the box, fixed on screen. The width stays between 1/8 and 4 times the full view.
function zoomView(view, factor, fx = 0.5, fy = 0.5) {
  const w = Math.min(MAX_WIDTH, Math.max(MIN_WIDTH, view.w / factor))
  const h = (w * HEIGHT) / WIDTH
  return { x: view.x + (view.w - w) * fx, y: view.y + (view.h - h) * fy, w, h }
}

// A view that frames the laid-out nodes with room for dots and labels, at the layout's aspect,
// never smaller than MIN_FIT_WIDTH and never outside the layout space.
function fitView(positions) {
  const points = [...positions.values()]
  if (points.length === 0) return FULL_VIEW
  const xs = points.map((p) => p.x)
  const ys = points.map((p) => p.y)
  const minX = Math.min(...xs)
  const maxX = Math.max(...xs)
  const minY = Math.min(...ys)
  const maxY = Math.max(...ys)
  const need = Math.max(
    maxX - minX + 2 * FIT_PAD_X,
    ((maxY - minY + 2 * FIT_PAD_Y) * WIDTH) / HEIGHT,
    MIN_FIT_WIDTH,
  )
  const w = Math.min(WIDTH, need)
  const h = (w * HEIGHT) / WIDTH
  const x = Math.min(WIDTH - w, Math.max(0, (minX + maxX) / 2 - w / 2))
  const y = Math.min(HEIGHT - h, Math.max(0, (minY + maxY) / 2 - h / 2))
  return { x, y, w, h }
}

const viewBoxOf = (view) => `${view.x} ${view.y} ${view.w} ${view.h}`

function scopedGraph(graph, scope, focusId) {
  if (scope !== 'around') return graph
  const keep = neighborhood(graph, focusId)
  return {
    nodes: graph.nodes.filter((node) => keep.has(node.id)),
    edges: graph.edges.filter((edge) => keep.has(edge.source) && keep.has(edge.target)),
  }
}

// `scope` is the saved choice ('around' | 'whole'); without one the graph starts around the
// focus note when there is one. `onScopeChange` lets the shell keep the choice with the tab.
export default function GraphView({ notes, focusId = null, scope: savedScope, onScopeChange, onOpenNote }) {
  const hasFocus = notes.some((note) => note.id === focusId)
  const [localScope, setLocalScope] = useState(null)
  const chosen = savedScope ?? localScope ?? 'around'
  const scope = hasFocus ? chosen : 'whole'
  const chooseScope = (next) => {
    setLocalScope(next)
    onScopeChange?.(next)
  }

  const full = useMemo(() => buildGraph(notes), [notes])
  const { graph, total, capped } = useMemo(
    () => capNodes(scopedGraph(full, scope, focusId)),
    [full, scope, focusId],
  )
  const signature = graphSignature(graph)

  // Positions depend on the link structure only, so a body edit that keeps the links is free.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const positions = useMemo(() => getLayout(graph, signature, { width: WIDTH, height: HEIGHT }), [signature])

  // The view belongs to one layout: a new structure starts from the full view again.
  const fitted = useMemo(() => fitView(positions), [positions])
  const [viewState, setViewState] = useState({ signature, view: fitted })
  const view = viewState.signature === signature ? viewState.view : fitted
  const setView = (next) => setViewState({ signature, view: next })

  const hasNotes = notes.length > 0
  const svgRef = useRef(null)
  const drag = useRef(null)
  const [box, setBox] = useState({ width: WIDTH, height: HEIGHT })

  useEffect(() => {
    const svg = svgRef.current
    if (!svg || typeof ResizeObserver === 'undefined') return undefined
    const observer = new ResizeObserver(([entry]) => {
      const { width, height } = entry.contentRect
      if (width > 0 && height > 0) setBox({ width, height })
    })
    observer.observe(svg)
    return () => observer.disconnect()
  }, [hasNotes])

  // Labels keep their size on screen whatever the zoom, so they are sized against it.
  const unitsPerPx = Math.max(view.w / box.width, view.h / box.height)
  const labelSize = Math.min(MAX_LABEL_UNITS, LABEL_PX * unitsPerPx)

  const cursorFraction = (clientX, clientY) => {
    const rect = svgRef.current?.getBoundingClientRect()
    if (!rect || rect.width === 0 || rect.height === 0) return [0.5, 0.5]
    return [(clientX - rect.left) / rect.width, (clientY - rect.top) / rect.height]
  }

  // React attaches wheel listeners as passive, so this one is native to be able to stop page scroll.
  useEffect(() => {
    const svg = svgRef.current
    if (!svg) return undefined
    const onWheel = (event) => {
      if (event.deltaY === 0) return
      event.preventDefault()
      const factor = event.deltaY < 0 ? WHEEL_STEP : 1 / WHEEL_STEP
      const [fx, fy] = cursorFraction(event.clientX, event.clientY)
      setViewState((prev) => {
        const current = prev.signature === signature ? prev.view : fitted
        return { signature, view: zoomView(current, factor, fx, fy) }
      })
    }
    svg.addEventListener('wheel', onWheel, { passive: false })
    return () => svg.removeEventListener('wheel', onWheel)
  }, [signature, hasNotes, fitted])

  const onPointerDown = (event) => {
    if (event.button !== 0) return
    drag.current = { x: event.clientX, y: event.clientY, view, moved: false }
    event.currentTarget.setPointerCapture?.(event.pointerId)
  }
  const onPointerMove = (event) => {
    const start = drag.current
    const rect = svgRef.current?.getBoundingClientRect()
    if (!start || !rect || rect.width === 0) return
    const dx = event.clientX - start.x
    const dy = event.clientY - start.y
    if (Math.abs(dx) + Math.abs(dy) < DRAG_THRESHOLD && !start.moved) return
    start.moved = true
    setView({
      ...start.view,
      x: start.view.x - (dx * start.view.w) / rect.width,
      y: start.view.y - (dy * start.view.h) / rect.height,
    })
  }
  const onPointerEnd = (event) => {
    drag.current = null
    event.currentTarget.releasePointerCapture?.(event.pointerId)
  }

  const nodes = graph.nodes
  const near = useMemo(() => {
    const ids = new Set()
    for (const { source, target } of graph.edges) {
      if (source === focusId) ids.add(target)
      if (target === focusId) ids.add(source)
    }
    return ids
  }, [graph, focusId])
  const sorted = useMemo(
    () => [...nodes].sort((a, b) => b.degree - a.degree || a.title.localeCompare(b.title)),
    [nodes],
  )

  const open = (id) => onOpenNote?.(id)
  const zoom = (factor) => setView(zoomView(view, factor))
  const hasLinks = graph.edges.length > 0
  const vaultHasLinks = full.edges.length > 0

  return (
    <section className="rb-graph" aria-label="Graph">
      <div className="rb-graph__main">
        <div className="rb-graph__bar">
          <div className="rb-graph__scope" role="radiogroup" aria-label="Graph scope">
            <label className="rb-graph__choice">
              <input
                type="radio"
                name="rb-graph-scope"
                checked={scope === 'around'}
                disabled={!hasFocus}
                onChange={() => chooseScope('around')}
              />
              <span>Around this note</span>
            </label>
            <label className="rb-graph__choice">
              <input
                type="radio"
                name="rb-graph-scope"
                checked={scope === 'whole'}
                onChange={() => chooseScope('whole')}
              />
              <span>Whole vault</span>
            </label>
          </div>
          <div className="rb-graph__zoom">
            <button type="button" className="rb-button" onClick={() => zoom(BUTTON_STEP)}>Zoom in</button>
            <button type="button" className="rb-button" onClick={() => zoom(1 / BUTTON_STEP)}>Zoom out</button>
            <button type="button" className="rb-button" onClick={() => setView(fitted)}>Reset view</button>
          </div>
        </div>
        {capped && (
          <p className="rb-graph__note">{`Showing the ${nodes.length} most-linked of ${total} notes`}</p>
        )}
        {notes.length === 0 ? (
          <p className="rb-graph__empty">No notes in this vault yet</p>
        ) : (
          <>
            {!vaultHasLinks && (
              <p className="rb-graph__empty">No links yet. Link notes with [[Note name]] to see them here.</p>
            )}
            {vaultHasLinks && !hasLinks && (
              <p className="rb-graph__empty">This note has no links yet.</p>
            )}
            <svg
              ref={svgRef}
              className="rb-graph__svg"
              role="img"
              aria-label="Link graph"
              viewBox={viewBoxOf(view)}
              onPointerDown={onPointerDown}
              onPointerMove={onPointerMove}
              onPointerUp={onPointerEnd}
              onPointerCancel={onPointerEnd}
            >
              <g>
                {graph.edges.map((edge) => {
                  const a = positions.get(edge.source)
                  const b = positions.get(edge.target)
                  if (!a || !b) return null
                  const touches = edge.source === focusId || edge.target === focusId
                  return (
                    <line
                      key={`${edge.source}\u0000${edge.target}`}
                      className={touches ? 'rb-graph__edge is-near' : 'rb-graph__edge'}
                      x1={a.x}
                      y1={a.y}
                      x2={b.x}
                      y2={b.y}
                    />
                  )
                })}
              </g>
              <g style={{ fontSize: `${labelSize}px`, strokeWidth: (labelSize * 3) / LABEL_PX }}>
                {nodes.map((node) => {
                  const at = positions.get(node.id)
                  if (!at) return null
                  const isFocus = node.id === focusId
                  return (
                    <g key={node.id}>
                      <circle
                        className={isFocus ? 'rb-graph__dot is-focus' : 'rb-graph__dot'}
                        cx={at.x}
                        cy={at.y}
                        r={radiusOf(node.degree)}
                        onPointerDown={(event) => event.stopPropagation()}
                        onClick={() => open(node.id)}
                      >
                        <title>{node.title}</title>
                      </circle>
                      {(isFocus || near.has(node.id)) && (
                        <text className="rb-graph__label" x={at.x} y={at.y - radiusOf(node.degree) - labelSize * 0.3} textAnchor="middle">
                          {node.title}
                        </text>
                      )}
                    </g>
                  )
                })}
              </g>
            </svg>
          </>
        )}
      </div>
      <div className="rb-graph__side">
        <h2 className="rb-graph__heading">Notes in graph</h2>
        <ul className="rb-graph__list" aria-label="Notes in graph">
          {sorted.map((node) => (
            <li key={node.id}>
              <button
                type="button"
                className={node.id === focusId ? 'rb-graph__item is-focus' : 'rb-graph__item'}
                onClick={() => open(node.id)}
              >
                {`${node.title}, ${node.degree} ${node.degree === 1 ? 'link' : 'links'}`}
              </button>
            </li>
          ))}
        </ul>
      </div>
    </section>
  )
}
