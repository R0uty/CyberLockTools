import { syntaxTree } from '@codemirror/language'
import { Decoration, ViewPlugin } from '@codemirror/view'
import { frontmatterEnd } from '../vault/note.js'

const HEADINGS = {
  ATXHeading1: 'h1', ATXHeading2: 'h2', ATXHeading3: 'h3', ATXHeading4: 'h4', ATXHeading5: 'h5', ATXHeading6: 'h6',
  SetextHeading1: 'h1', SetextHeading2: 'h2',
}
const INLINE = { StrongEmphasis: 'strong', Emphasis: 'em', InlineCode: 'code' }
const MARKS = new Set(['EmphasisMark', 'CodeMark'])

// Style and hide Markdown marks. Only decorations are produced; no HTML is ever injected.
// `ranges` limits the walk (the view passes its visible ranges); it defaults to the whole doc.
export function livePreviewRanges(state, ranges = [{ from: 0, to: state.doc.length }]) {
  const { doc } = state
  const active = new Set()
  for (const sel of state.selection.ranges) {
    for (let n = doc.lineAt(sel.from).number; n <= doc.lineAt(sel.to).number; n++) active.add(n)
  }
  const out = []
  const fenced = []
  const quoteLines = new Set()

  const hide = (from, to) => {
    if (from >= to) return
    const first = doc.lineAt(from)
    if (to > first.to || active.has(first.number)) return
    out.push({ from, to, kind: 'hide' })
  }
  const mark = (from, to, kind) => {
    if (from < to) out.push({ from, to, kind })
  }
  const line = (pos, kind) => {
    const l = doc.lineAt(pos)
    out.push({ from: l.from, to: l.to, kind })
  }
  // A mark followed by a single space hides the space too, so the text lines up.
  const withSpace = (node) => (doc.sliceString(node.to, node.to + 1) === ' ' ? node.to + 1 : node.to)

  // Markdown reads the properties at the top as a rule and an underlined heading.
  const head = doc.sliceString(0, 4) === '---\n' || doc.sliceString(0, 5) === '---\r\n'
  const skip = head ? frontmatterEnd(doc.toString()) : 0

  const tree = syntaxTree(state)
  for (const range of ranges) {
    tree.iterate({
      from: range.from,
      to: range.to,
      enter: (node) => {
        const { name } = node
        if (node.from < skip && name !== 'Document') return node.to > skip
        if (name === 'FencedCode') {
          fenced.push({ from: node.from, to: node.to })
          return false
        }
        if (HEADINGS[name]) {
          // An underlined heading can span lines; the last one is the underline.
          const last = name.startsWith('Setext') ? doc.lineAt(node.to).number - 1 : doc.lineAt(node.from).number
          for (let n = doc.lineAt(node.from).number; n <= last; n++) line(doc.line(n).from, HEADINGS[name])
        } else if (name === 'HeaderMark') {
          // Only the opening mark owns the space after it; a closing `#` run just hides.
          hide(node.from, node.from === node.node.parent?.from ? withSpace(node) : node.to)
        } else if (INLINE[name]) {
          const kids = []
          for (let c = node.node.firstChild; c; c = c.nextSibling) if (MARKS.has(c.name)) kids.push(c)
          if (kids.length >= 2) mark(kids[0].to, kids[kids.length - 1].from, INLINE[name])
        } else if (MARKS.has(name)) {
          hide(node.from, node.to)
        } else if (name === 'Link') {
          const marks = []
          let hasUrl = false
          for (let c = node.node.firstChild; c; c = c.nextSibling) {
            if (c.name === 'LinkMark') marks.push(c)
            else if (c.name === 'URL') hasUrl = true
          }
          if (hasUrl && marks.length >= 4) {
            mark(marks[0].to, marks[1].from, 'link')
            hide(marks[0].from, marks[0].to)
            hide(marks[1].from, node.to)
          }
        } else if (name === 'Blockquote') {
          const last = doc.lineAt(Math.min(node.to, doc.length)).number
          for (let n = doc.lineAt(node.from).number; n <= last; n++) quoteLines.add(n)
        } else if (name === 'QuoteMark') {
          hide(node.from, withSpace(node))
        }
      },
    })
  }
  for (const n of quoteLines) line(doc.line(n).from, 'quote')

  const result = out.filter(
    (r) =>
      // The quote's border runs on beside code inside it.
      r.kind === 'quote' ||
      (!fenced.some((f) => r.from < f.to && r.to > f.from) &&
        !(r.from === r.to && fenced.some((f) => r.from >= f.from && r.from <= f.to))),
  )
  // Nodes can be reached twice when visible ranges touch; keep one of each.
  const seen = new Set()
  return result
    .filter((r) => {
      const key = `${r.from}:${r.to}:${r.kind}`
      if (seen.has(key)) return false
      seen.add(key)
      return true
    })
    .sort((a, b) => a.from - b.from || a.to - b.to)
}

const hideDeco = Decoration.replace({})

// The Markdown parse is incremental: rebuild when it advances too, or unparsed areas stay raw.
export function needsRebuild(update) {
  return (
    update.docChanged ||
    update.selectionSet ||
    update.viewportChanged ||
    syntaxTree(update.startState) !== syntaxTree(update.state)
  )
}

function build(view) {
  const decos = []
  for (const r of livePreviewRanges(view.state, view.visibleRanges)) {
    if (r.kind === 'hide') decos.push(hideDeco.range(r.from, r.to))
    else if (r.kind === 'quote' || /^h[1-6]$/.test(r.kind)) {
      decos.push(Decoration.line({ class: `rb-md-${r.kind}` }).range(r.from))
    } else decos.push(Decoration.mark({ class: `rb-md-${r.kind}` }).range(r.from, r.to))
  }
  return Decoration.set(decos, true)
}

export const livePreview = ViewPlugin.fromClass(
  class {
    constructor(view) {
      this.decorations = build(view)
    }

    update(update) {
      if (needsRebuild(update)) {
        this.decorations = build(update.view)
      }
    }
  },
  { decorations: (plugin) => plugin.decorations },
)
