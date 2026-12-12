import { buildDiffRows, getDiffStats, normalizeDiffInput } from '../../utils/diffViewer.js'

const PREFIX = { same: '  ', removed: '- ', added: '+ ' }

export default {
  slug: 'diff',
  fields: [
    { name: 'left', label: 'Original', kind: 'textarea' },
    { name: 'right', label: 'Updated', kind: 'textarea' },
    { name: 'mode', label: 'Mode', kind: 'select', options: ['text', 'json'] },
  ],
  defaults: { left: '', right: '', mode: 'text' },
  run({ left, right, mode }) {
    const a = String(left)
    const b = String(right)
    if (!a.trim() && !b.trim()) return { output: '' }
    let rows
    try {
      rows = buildDiffRows(normalizeDiffInput(a, mode), normalizeDiffInput(b, mode))
    } catch (err) {
      return { error: `Unable to compare ${String(mode).toUpperCase()}: ${err.message}` }
    }
    const { added, removed } = getDiffStats(rows)
    const lines = rows.map((row) => PREFIX[row.type] + (row.type === 'added' ? row.rightText : row.leftText))
    return { output: [`+${added} -${removed}`, ...lines].join('\n') }
  },
}
