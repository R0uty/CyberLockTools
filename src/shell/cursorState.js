import { checklistItemText } from '../flows/flowStage.js'

// The cursor state the shell keeps: same object back when nothing the side pane reads has changed,
// so a keystroke on an ordinary line does not re-render the shell. `text` is only current whenever
// `item` (the checklist item text, or null) changes; consumers must derive from the item alone.
export function nextCursor(prev, noteId, line, text) {
  const item = checklistItemText(text)
  if (prev && prev.noteId === noteId && prev.line === line && prev.item === item) return prev
  return { noteId, line, item, text }
}
