import { syntaxTree } from '@codemirror/language'
import { Decoration, EditorView, ViewPlugin } from '@codemirror/view'
import { WIKILINK } from '../vault/links.js'
import { frontmatterEnd } from '../vault/note.js'
import { needsRebuild } from './livePreview.js'

const LINK = new RegExp(WIKILINK.source, 'g')
const CODE = new Set(['FencedCode', 'InlineCode', 'CodeBlock'])

// Style `[[links]]` and hide their brackets off the cursor line. `ranges` defaults to the whole doc.
export function wikiLinkRanges(state, ranges = [{ from: 0, to: state.doc.length }]) {
  const { doc } = state
  const active = new Set()
  for (const sel of state.selection.ranges) {
    for (let n = doc.lineAt(sel.from).number; n <= doc.lineAt(sel.to).number; n++) active.add(n)
  }
  const tree = syntaxTree(state)
  const head = doc.sliceString(0, 4) === '---\n' || doc.sliceString(0, 5) === '---\r\n'
  const skip = head ? frontmatterEnd(doc.toString()) : 0
  const out = []
  const seen = new Set()
  for (const range of ranges) {
    for (let n = doc.lineAt(range.from).number; n <= doc.lineAt(range.to).number; n++) {
      const line = doc.line(n)
      if (seen.has(n) || !line.text.includes('[[')) continue
      seen.add(n)
      for (const m of line.text.matchAll(LINK)) {
        const from = line.from + m.index
        const to = from + m[0].length
        if (from < skip || !m[1].trim()) continue
        let inCode = false
        tree.iterate({ from, to, enter: (node) => { if (CODE.has(node.name)) inCode = true } })
        if (inCode) continue
        const open = m[3] === undefined ? from + 2 : to - 2 - m[3].length
        if (!active.has(n)) {
          out.push({ from, to: open, kind: 'hide' }, { from: to - 2, to, kind: 'hide' })
        }
        out.push({ from: open, to: to - 2, kind: 'wikilink', target: m[1].trim() })
      }
    }
  }
  return out.filter((r) => r.from < r.to).sort((a, b) => a.from - b.from || a.to - b.to)
}

const hideDeco = Decoration.replace({})

function build(view) {
  return Decoration.set(
    wikiLinkRanges(view.state, view.visibleRanges).map((r) =>
      r.kind === 'hide'
        ? hideDeco.range(r.from, r.to)
        : Decoration.mark({ class: 'rb-md-wikilink', attributes: { 'data-link': r.target } }).range(r.from, r.to),
    ),
    true,
  )
}

const isMac = /Mac|iPhone|iPad/.test(globalThis.navigator?.platform ?? '')

// `onOpen(target)` runs on a primary click on a link. In the line being edited a plain click
// places the cursor, so the link's text can be changed; Ctrl/Cmd+click opens it anywhere.
export function wikiLinks(onOpen) {
  return [
    ViewPlugin.fromClass(
      class {
        constructor(view) {
          this.decorations = build(view)
        }

        update(update) {
          if (needsRebuild(update)) this.decorations = build(update.view)
        }
      },
      { decorations: (plugin) => plugin.decorations },
    ),
    EditorView.domEventHandlers({
      mousedown(event, view) {
        // On a Mac, Ctrl+click is a right click.
        const opener = isMac ? event.metaKey : event.ctrlKey
        const other = isMac ? event.ctrlKey : event.metaKey
        if (event.button !== 0 || event.shiftKey || event.altKey || other) return false
        const link = event.target.closest?.('.rb-md-wikilink')
        if (!link) return false
        if (!opener && view.hasFocus) {
          const { doc, selection } = view.state
          const at = doc.lineAt(view.posAtDOM(link))
          if (selection.ranges.some((r) => r.from <= at.to && r.to >= at.from)) return false
        }
        onOpen(link.dataset.link)
        return true
      },
    }),
  ]
}
