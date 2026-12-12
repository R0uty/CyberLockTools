import { linkNameFor } from '../vault/links.js'

// Deliberately no static import of @codemirror/autocomplete: it is loaded lazily by NoteEditor.
function applyLink(view, completion, from, to) {
  const doc = view.state.doc
  const closed = doc.sliceString(to, to + 2) === ']]'
  const insert = closed ? completion.label : completion.label + ']]'
  view.dispatch({
    changes: { from, to, insert },
    selection: { anchor: from + completion.label.length + 2 },
    scrollIntoView: true,
    userEvent: 'input.complete',
  })
}

export function linkCompletionSource(getNotes) {
  return (context) => {
    const match = context.matchBefore(/\[\[([^[\]\n|#]*)$/)
    if (!match) return null
    const notes = getNotes() || []
    return {
      from: match.from + 2,
      options: notes.map((note) => {
        const slash = note.path.lastIndexOf('/')
        const option = { label: linkNameFor(note, notes), apply: applyLink }
        if (slash > 0) option.detail = note.path.slice(0, slash)
        return option
      }),
      validFor: /^[^[\]\n|#]*$/,
    }
  }
}
