import { act, screen } from '@testing-library/react'
import { EditorView } from '@codemirror/view'

export function getEditorView(label) {
  const view = EditorView.findFromDOM(screen.getByLabelText(label))
  if (!view) throw new Error(`No editor found for label "${label}"`)
  return view
}

export function setEditorText(label, text) {
  const view = getEditorView(label)
  act(() => {
    view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: text } })
  })
}

export function getEditorText(label) {
  return getEditorView(label).state.doc.toString()
}
