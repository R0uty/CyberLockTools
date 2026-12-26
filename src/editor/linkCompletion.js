import { linkNamesFor, linkRoundTrips } from '../vault/links.js'

// The rest of a name the cursor is in the middle of, when its link is closed further on.
const REST_OF_NAME = /^[^[\]\n|#]*(?=(?:[|#][^[\]\n]*)?\]\])/

function applyLink(view, completion, from, cursor) {
  const doc = view.state.doc
  const rest = REST_OF_NAME.exec(doc.sliceString(cursor, doc.lineAt(cursor).to))
  const closed = rest !== null
  const to = closed ? cursor + rest[0].length : cursor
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
    const names = linkNamesFor(notes)
    return {
      from: match.from + 2,
      // A name with link syntax in it (an older note such as `C# notes`) would not link back.
      options: notes.filter((note) => linkRoundTrips(names.get(note.id), note, notes)).map((note) => {
        const slash = note.path.lastIndexOf('/')
        const option = { label: names.get(note.id), apply: applyLink }
        if (slash > 0) option.detail = note.path.slice(0, slash)
        return option
      }),
      validFor: /^[^[\]\n|#]*$/,
    }
  }
}
