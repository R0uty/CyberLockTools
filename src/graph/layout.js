const REPULSION = 900
const REPULSION_RADIUS = 80
const SPRING_LENGTH = 40
const SPRING_STRENGTH = 0.05
const CENTER_PULL = 0.01
const DAMPING = 0.85
const MAX_SPEED = 20
const GRID_THRESHOLD = 300
const BAND_MARGIN = 20
const BAND_GAP = 40
const BAND_MIN_GAP = 20
const BAND_MIN_WIDTH = 300
const ORPHAN_SPACING = 12
const ORPHAN_ROW_GAP = 12
const ORPHAN_MAX_SPACING = 24

// Small seeded PRNG so the same graph and seed always start from the same positions.
function mulberry32(seed) {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

function repel(i, j, pos, force, rand) {
  let dx = pos[2 * i] - pos[2 * j]
  let dy = pos[2 * i + 1] - pos[2 * j + 1]
  let d2 = dx * dx + dy * dy
  if (d2 > REPULSION_RADIUS * REPULSION_RADIUS) return
  if (d2 < 1) {
    dx = rand() - 0.5
    dy = rand() - 0.5
    d2 = 1
  }
  const d = Math.sqrt(d2)
  const push = REPULSION / d2
  const fx = (dx / d) * push
  const fy = (dy / d) * push
  force[2 * i] += fx
  force[2 * i + 1] += fy
  force[2 * j] -= fx
  force[2 * j + 1] -= fy
}

function repelAllPairs(count, pos, force, rand) {
  for (let i = 0; i < count; i++) {
    for (let j = i + 1; j < count; j++) repel(i, j, pos, force, rand)
  }
}

// Buckets nodes into cells as wide as the repulsion radius, so only adjacent cells are scanned.
function repelByGrid(count, pos, force, rand, width, height) {
  const cols = Math.floor(width / REPULSION_RADIUS) + 1
  const rows = Math.floor(height / REPULSION_RADIUS) + 1
  const cells = new Map()
  const cellOf = (i) => ({
    cx: Math.min(cols - 1, Math.max(0, Math.floor(pos[2 * i] / REPULSION_RADIUS))),
    cy: Math.min(rows - 1, Math.max(0, Math.floor(pos[2 * i + 1] / REPULSION_RADIUS))),
  })
  for (let i = 0; i < count; i++) {
    const { cx, cy } = cellOf(i)
    const key = cy * cols + cx
    if (!cells.has(key)) cells.set(key, [])
    cells.get(key).push(i)
  }
  for (let i = 0; i < count; i++) {
    const { cx, cy } = cellOf(i)
    for (let ny = Math.max(0, cy - 1); ny <= Math.min(rows - 1, cy + 1); ny++) {
      for (let nx = Math.max(0, cx - 1); nx <= Math.min(cols - 1, cx + 1); nx++) {
        for (const j of cells.get(ny * cols + nx) ?? []) {
          if (j > i) repel(i, j, pos, force, rand)
        }
      }
    }
  }
}

function pullSprings(springs, pos, force) {
  for (const [a, b] of springs) {
    const dx = pos[2 * b] - pos[2 * a]
    const dy = pos[2 * b + 1] - pos[2 * a + 1]
    const d = Math.sqrt(dx * dx + dy * dy) || 1
    const pull = (d - SPRING_LENGTH) * SPRING_STRENGTH
    const fx = (dx / d) * pull
    const fy = (dy / d) * pull
    force[2 * a] += fx
    force[2 * a + 1] += fy
    force[2 * b] -= fx
    force[2 * b + 1] -= fy
  }
}

const clamp = (value, min, max) => Math.min(max, Math.max(min, value))

// Lays the unlinked nodes as a block of rows spread over `bandWidth`, centred on `centerX`,
// the first row at `top`. Returns the positions and the block's height.
function placeOrphans(orphans, bandWidth, centerX, top) {
  const cols = Math.max(1, Math.min(orphans.length, Math.floor(bandWidth / ORPHAN_SPACING) + 1))
  const spacing = cols > 1 ? clamp(bandWidth / (cols - 1), ORPHAN_SPACING, ORPHAN_MAX_SPACING) : 0
  const left = centerX - ((cols - 1) * spacing) / 2
  const points = orphans.map((node, i) => ({
    id: node.id,
    x: left + (i % cols) * spacing,
    y: top + Math.floor(i / cols) * ORPHAN_ROW_GAP,
  }))
  return { points, rows: Math.ceil(orphans.length / cols) }
}

const rowsFor = (count, bandWidth) =>
  Math.ceil(count / Math.max(1, Math.min(count, Math.floor(bandWidth / ORPHAN_SPACING) + 1)))

// Deterministic force-directed layout. Linked nodes are simulated; nodes without edges sit in a
// compact band of rows directly below them (or centred when nothing is linked), so a fitted view
// of the result stays tight. Returns a Map of id -> { x, y } inside the bounds.
export function layoutGraph(graph, { width = 1000, height = 700, ticks = 300, seed = 1 } = {}) {
  const positions = new Map()
  const index = new Map()
  const linked = new Set()
  for (const { source, target } of graph.edges) {
    if (source === target) continue
    linked.add(source)
    linked.add(target)
  }
  const orphans = graph.nodes.filter((node) => !linked.has(node.id))

  const movable = graph.nodes.filter((node) => linked.has(node.id))
  movable.forEach((node, i) => index.set(node.id, i))
  const count = movable.length
  const rand = mulberry32(seed)
  const pos = new Float64Array(2 * count)
  const vel = new Float64Array(2 * count)
  for (let i = 0; i < count; i++) {
    pos[2 * i] = rand() * width
    pos[2 * i + 1] = rand() * height
  }
  const springs = graph.edges
    .filter((e) => e.source !== e.target && index.has(e.source) && index.has(e.target))
    .map((e) => [index.get(e.source), index.get(e.target)])
  const centerX = width / 2
  const centerY = height / 2

  for (let tick = 0; tick < ticks; tick++) {
    const force = new Float64Array(2 * count)
    if (count > GRID_THRESHOLD) repelByGrid(count, pos, force, rand, width, height)
    else repelAllPairs(count, pos, force, rand)
    pullSprings(springs, pos, force)
    const cooling = 1 - tick / ticks
    for (let i = 0; i < count; i++) {
      force[2 * i] += (centerX - pos[2 * i]) * CENTER_PULL
      force[2 * i + 1] += (centerY - pos[2 * i + 1]) * CENTER_PULL
      const vx = clamp((vel[2 * i] + force[2 * i]) * DAMPING * cooling, -MAX_SPEED, MAX_SPEED)
      const vy = clamp((vel[2 * i + 1] + force[2 * i + 1]) * DAMPING * cooling, -MAX_SPEED, MAX_SPEED)
      vel[2 * i] = vx
      vel[2 * i + 1] = vy
      pos[2 * i] = clamp(pos[2 * i] + vx, 0, width)
      pos[2 * i + 1] = clamp(pos[2 * i + 1] + vy, 0, height)
    }
  }

  if (orphans.length > 0 && count === 0) {
    // Nothing linked: a squarish block centred in the canvas.
    const cols = Math.ceil(Math.sqrt(orphans.length))
    const blockWidth = Math.min(width, (cols - 1) * ORPHAN_SPACING)
    const rows = Math.ceil(orphans.length / cols)
    const top = clamp((height - (rows - 1) * ORPHAN_ROW_GAP) / 2, 0, height)
    const placed = placeOrphans(orphans, blockWidth, width / 2, top)
    for (const p of placed.points) positions.set(p.id, { x: p.x, y: p.y })
  } else if (orphans.length > 0) {
    let minX = Infinity
    let maxX = -Infinity
    let minY = Infinity
    let maxY = -Infinity
    for (let i = 0; i < count; i++) {
      minX = Math.min(minX, pos[2 * i])
      maxX = Math.max(maxX, pos[2 * i])
      minY = Math.min(minY, pos[2 * i + 1])
      maxY = Math.max(maxY, pos[2 * i + 1])
    }
    const mid = (minX + maxX) / 2
    // Band as wide as the group (at least BAND_MIN_WIDTH); widen it if the rows would not fit below.
    let bandWidth = clamp(maxX - minX, Math.min(BAND_MIN_WIDTH, width), width)
    const room = height - BAND_MARGIN - (maxY - minY) - BAND_GAP
    if ((rowsFor(orphans.length, bandWidth) - 1) * ORPHAN_ROW_GAP > room) bandWidth = width
    const rows = rowsFor(orphans.length, bandWidth)
    const bandHeight = (rows - 1) * ORPHAN_ROW_GAP
    const groupHeight = maxY - minY
    // Stack (group, gap, band) centred vertically; squeeze the group if even a minimal gap will not fit.
    let gap = BAND_GAP
    let scale = 1
    const available = height - BAND_MARGIN
    if (groupHeight + gap + bandHeight > available) {
      gap = BAND_MIN_GAP
      if (groupHeight + gap + bandHeight > available) {
        scale = Math.max(0, (available - gap - bandHeight) / groupHeight)
      }
    }
    const stack = groupHeight * scale + gap + bandHeight
    const stackTop = clamp((height - stack) / 2, 0, Math.max(0, available - stack))
    for (let i = 0; i < count; i++) {
      pos[2 * i + 1] = stackTop + (pos[2 * i + 1] - minY) * scale
    }
    const half = (Math.min(orphans.length, Math.floor(bandWidth / ORPHAN_SPACING) + 1) - 1) * ORPHAN_SPACING
    const bandCenter = clamp(mid, half / 2, width - half / 2)
    const bandTop = stackTop + groupHeight * scale + gap
    const placed = placeOrphans(orphans, bandWidth, bandCenter, bandTop)
    for (const p of placed.points) {
      positions.set(p.id, { x: clamp(p.x, 0, width), y: clamp(p.y, 0, height) })
    }
  }
  movable.forEach((node, i) => positions.set(node.id, { x: pos[2 * i], y: pos[2 * i + 1] }))
  // Keep the map in the graph's node order.
  return new Map(graph.nodes.map((node) => [node.id, positions.get(node.id)]))
}
