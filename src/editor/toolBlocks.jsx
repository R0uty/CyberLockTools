import React from 'react'
import { createRoot } from 'react-dom/client'
import { EditorState, Facet, Prec, StateField } from '@codemirror/state'
import { Decoration, EditorView, WidgetType, keymap } from '@codemirror/view'
import { syntaxTree } from '@codemirror/language'
import { findToolBlocks } from '../blocks/findToolBlocks'
import { parseBlockBody, serializeBlock } from '../blocks/blockFormat'
import { titleForSlug } from '../blocks/toolSlugs'
import ToolBlockCard from './ToolBlockCard.jsx'

// Rewrite the block that starts at `at` in the current state. Only a user edit in a
// card calls this; a block the app cannot read (unknown slug, body that does not
// parse) is never rewritten, so its text stays exactly as typed.
export function writeBlock(view, at, data) {
  const block = findToolBlocks(view.state).find((b) => b.from === at)
  if (!block || !titleForSlug(block.slug) || !parseBlockBody(block.body).ok) return false
  const insert = serializeBlock(block.slug, data)
  // `input.type` lets the history join quick typing in a field into one undo step.
  if (view.state.doc.sliceString(block.from, block.to) !== insert) {
    view.dispatch({ changes: { from: block.from, to: block.to, insert }, userEvent: 'input.type.tool' })
  }
  return true
}

function editSource(view, at) {
  const block = findToolBlocks(view.state).find((b) => b.from === at)
  if (!block) return
  view.dispatch({ selection: { anchor: block.bodyFrom }, scrollIntoView: true })
  view.focus()
}

// `(slug) => void` that opens a tool in its own tab. The editor supplies one that forwards to its latest prop.
export const openToolHandler = Facet.define({ combine: (handlers) => handlers[0] ?? null })

// The React root behind each widget's DOM, so a changed body re-renders in place.
const mounted = new WeakMap()

class ToolBlockWidget extends WidgetType {
  constructor(slug, body) {
    super()
    this.slug = slug
    this.body = body
  }

  eq(other) {
    return other.slug === this.slug && other.body === this.body
  }

  toDOM(view) {
    // The space around a card is the slot's padding. CodeMirror does not count margins, so with
    // them every click below a card would land too low.
    const dom = document.createElement('div')
    dom.className = 'rb-block-slot'
    const card = dom.appendChild(document.createElement('div'))
    card.className = 'rb-block'
    mounted.set(dom, { root: createRoot(card), slug: this.slug })
    this.render(dom, view)
    return dom
  }

  updateDOM(dom, view) {
    const entry = mounted.get(dom)
    if (!entry || entry.slug !== this.slug) return false
    this.render(dom, view)
    return true
  }

  // Positions are read when the user acts, never captured: text above the block may have moved it.
  render(dom, view) {
    const openTool = view.state.facet(openToolHandler)
    mounted.get(dom).root.render(
      <ToolBlockCard
        slug={this.slug}
        parsed={parseBlockBody(this.body)}
        onChange={(data) => writeBlock(view, view.posAtDOM(dom), data)}
        onEditSource={() => editSource(view, view.posAtDOM(dom))}
        onOpenTool={openTool ? () => openTool(this.slug) : null}
      />,
    )
  }

  destroy(dom) {
    const entry = mounted.get(dom)
    mounted.delete(dom)
    // Unmounting synchronously can happen while React is rendering; defer it.
    if (entry) queueMicrotask(() => entry.root.unmount())
  }

  ignoreEvent() {
    return true
  }
}

// A cursor just before a block is not in it: a note opens with the cursor at 0, and inserting a
// block leaves it at the start of the next one.
function decorate(state, blocks) {
  const heads = state.selection.ranges.map((r) => r.head)
  return Decoration.set(
    blocks
      .filter((b) => !heads.some((h) => h > b.from && h <= b.to))
      .map((b) => Decoration.replace({ widget: new ToolBlockWidget(b.slug, b.body), block: true }).range(b.from, b.to)),
  )
}

const toolBlockField = StateField.define({
  create(state) {
    const blocks = findToolBlocks(state)
    return { blocks, decorations: decorate(state, blocks) }
  },
  update(value, tr) {
    // The Markdown parse is incremental, so a block can appear without a doc change.
    const reparsed = tr.docChanged || syntaxTree(tr.startState) !== syntaxTree(tr.state)
    if (!reparsed && !tr.selection) return value
    const blocks = reparsed ? findToolBlocks(tr.state) : value.blocks
    return { blocks, decorations: decorate(tr.state, blocks) }
  },
  provide: (field) => EditorView.decorations.from(field, (value) => value.decorations),
})

// The block whose card starts right after the cursor, if any.
function blockAfterCursor(state) {
  const { ranges, main } = state.selection
  if (ranges.length !== 1 || !main.empty) return null
  return state.field(toolBlockField).blocks.find((b) => b.from === main.head) ?? null
}

// Text put just before a block would join its opening fence and break it: it gets its own line.
const ownLineBeforeBlock = EditorState.transactionFilter.of((tr) => {
  if (!tr.docChanged || !tr.isUserEvent('input') || tr.isUserEvent('input.type.tool')) return tr
  const block = blockAfterCursor(tr.startState)
  if (!block) return tr
  let end = null
  tr.changes.iterChanges((from, to, _start, newEnd, text) => {
    if (from === block.from && to === from && !text.toString().endsWith('\n')) end = newEnd
  })
  return end === null ? tr : [tr, { changes: { from: end, insert: '\n' }, sequential: true }]
})

// There is no text line beside a card, so the browser would put a typed letter after it.
const typeBeforeBlock = EditorView.domEventHandlers({
  beforeinput(event, view) {
    if (event.inputType !== 'insertText' || !event.data || view.state.readOnly) return false
    // Not for the fields inside a card.
    if (event.target !== view.contentDOM || !blockAfterCursor(view.state)) return false
    event.preventDefault()
    view.dispatch(view.state.replaceSelection(event.data), { userEvent: 'input.type', scrollIntoView: true })
    return true
  },
})

// Delete before a card selects the block, which shows its text; pressed again it removes it.
const deleteBeforeBlock = Prec.high(keymap.of([{
  key: 'Delete',
  run(view) {
    const block = blockAfterCursor(view.state)
    if (!block) return false
    view.dispatch({ selection: { anchor: block.from, head: block.to }, scrollIntoView: true })
    return true
  },
}]))

export function toolBlocks() {
  return [toolBlockField, ownLineBeforeBlock, typeBeforeBlock, deleteBeforeBlock]
}
