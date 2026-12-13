import { syntaxTree } from '@codemirror/language'
import { Prec } from '@codemirror/state'
import { Decoration, EditorView, ViewPlugin, WidgetType, keymap } from '@codemirror/view'
import { needsRebuild } from './livePreview.js'

const CODE = new Set(['FencedCode', 'CodeBlock'])

// One entry per GFM task marker (`[ ]`, `[x]`, `[X]`), skipping any inside code.
export function taskMarkers(state, ranges = [{ from: 0, to: state.doc.length }]) {
  const out = []
  const seen = new Set()
  for (const range of ranges) {
    syntaxTree(state).iterate({
      from: range.from,
      to: range.to,
      enter: (node) => {
        if (CODE.has(node.name)) return false
        if (node.name === 'TaskMarker' && !seen.has(node.from)) {
          seen.add(node.from)
          out.push({ from: node.from, to: node.to, checked: state.sliceDoc(node.from, node.to).toLowerCase() === '[x]' })
        }
        return undefined
      },
    })
  }
  return out
}

// Flip the marker that starts at `from`. One undo step.
export function toggleTask(view, from) {
  const marker = taskMarkers(view.state).find((m) => m.from === from)
  if (!marker) return false
  view.dispatch({
    changes: { from: marker.from, to: marker.to, insert: marker.checked ? '[ ]' : '[x]' },
    userEvent: 'input.toggle',
  })
  return true
}

class CheckboxWidget extends WidgetType {
  constructor(checked) {
    super()
    this.checked = checked
  }

  eq(other) {
    return other.checked === this.checked
  }

  toDOM() {
    const box = document.createElement('input')
    box.type = 'checkbox'
    box.className = 'rb-task'
    box.setAttribute('aria-label', 'Done')
    box.checked = this.checked
    return box
  }

  // The plugin's mousedown handler owns the click; keep the native toggle from racing the text change.
  ignoreEvent(event) {
    return event.type !== 'mousedown'
  }
}

function build(view) {
  const { selection } = view.state
  return Decoration.set(
    taskMarkers(view.state, view.visibleRanges)
      .filter((m) => !selection.ranges.some((r) => r.from <= m.to && r.to >= m.from))
      .map((m) => Decoration.replace({ widget: new CheckboxWidget(m.checked) }).range(m.from, m.to)),
    true,
  )
}

function toggleOnLine(view) {
  const line = view.state.doc.lineAt(view.state.selection.main.head)
  const marker = taskMarkers(view.state, [{ from: line.from, to: line.to }]).find((m) => m.from >= line.from && m.to <= line.to)
  return marker ? toggleTask(view, marker.from) : false
}

export function taskCheckboxes() {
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
        if (event.button !== 0 || !event.target.closest?.('.rb-task')) return false
        const from = view.posAtDOM(event.target)
        const marker = taskMarkers(view.state).find((m) => m.from === from)
        if (!marker) return false
        toggleTask(view, from)
        event.preventDefault()
        return true
      },
    }),
    Prec.high(keymap.of([{ key: 'Mod-Enter', run: toggleOnLine }])),
  ]
}
