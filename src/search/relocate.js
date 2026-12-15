export const lf = text => String(text ?? '').replace(/\r\n?/g, '\n')

// Where a hit now lives in `body`: the same range if its text is still there, else the
// occurrence of the text nearest the old line, else the start of that line.
export function relocate(body, { from, to, text, line }) {
  const b = lf(body)
  if (text && b.slice(from, to) === text) return { from, to }
  if (text) {
    let best = null
    let ln = 1
    let scanned = 0
    let at = b.indexOf(text)
    while (at !== -1) {
      for (let k = b.indexOf('\n', scanned); k !== -1 && k < at; k = b.indexOf('\n', scanned)) { ln++; scanned = k + 1 }
      const dist = Math.abs(ln - line)
      if (!best || dist < best.dist) best = { from: at, dist }
      at = b.indexOf(text, at + 1)
    }
    if (best) return { from: best.from, to: best.from + text.length }
  }
  const lines = b.split('\n')
  const target = Math.min(Math.max(line, 1), lines.length)
  let start = 0
  for (let i = 0; i < target - 1; i++) start += lines[i].length + 1
  return { from: start, to: start }
}
