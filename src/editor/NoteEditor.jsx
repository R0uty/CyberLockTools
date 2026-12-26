import React, { useEffect, useRef } from 'react'
import { Annotation, EditorState, Transaction } from '@codemirror/state'
import { EditorView, keymap } from '@codemirror/view'
import { HighlightStyle, syntaxHighlighting, syntaxTree } from '@codemirror/language'
import { markdownKeymap, markdownLanguage } from '@codemirror/lang-markdown'
import { livePreview } from './livePreview'
import { wikiLinks } from './wikiLinks'
import { taskCheckboxes } from './taskCheckboxes'
import { frontmatterEnd } from '../vault/note.js'
import { imageInput, imagesChanged, noteImages } from './noteImages'
import { autocompletion } from '@codemirror/autocomplete'
import { linkCompletionSource } from './linkCompletion'
import { openToolHandler, toolBlocks } from './toolBlocks.jsx'
import { tags } from '@lezer/highlight'
import { defaultKeymap, history, historyKeymap, indentWithTab } from '@codemirror/commands'

const silent = Annotation.define()

// Texts the editor emitted that the parent has not echoed back yet. Capped in case a parent never echoes.
const MAX_UNECHOED = 64

const theme = EditorView.theme({
  '&': {
    height: '100%',
    color: 'var(--ink)',
    backgroundColor: 'transparent',
    fontFamily: 'var(--font-body)',
    fontSize: '19px',
  },
  '&.cm-focused': { outline: '2px solid var(--lapis)', outlineOffset: '-2px' },
  '.cm-scroller': { fontFamily: 'inherit', lineHeight: '1.6', overflow: 'auto' },
  '.cm-content': { caretColor: 'var(--lapis)', padding: '18px 40px 30px 56px' },
  '.cm-line': { padding: '0' },
  '.rb-task': { accentColor: 'var(--rubric)', verticalAlign: 'middle', marginRight: '4px' },
  '.cm-cursor, .cm-dropCursor': { borderLeftColor: 'var(--lapis)' },
  '.cm-selectionBackground, &.cm-focused > .cm-scroller > .cm-selectionLayer .cm-selectionBackground': {
    backgroundColor: 'var(--selected)',
  },
})

const codeFont = syntaxHighlighting(
  HighlightStyle.define([
    { tag: tags.monospace, fontFamily: 'var(--font-mono)', fontSize: 'var(--text-mono)' },
  ]),
)

// Where to insert when `pos` is inside a code block: below it, as text put inside would split it.
function outsideCode(state, pos) {
  for (let node = syntaxTree(state).resolveInner(pos); node; node = node.parent) {
    if (node.name === 'FencedCode' && pos > node.from && pos < node.to) return node.to
  }
  return pos
}

function insertAsBlock(view, text) {
  const { main } = view.state.selection
  const doc = view.state.doc
  // A note opens with the cursor above its properties: a block put there, or among them, would
  // stop them being read, and a finding would drop out of its report.
  const start = frontmatterEnd(doc.toString())
  let from = Math.max(main.from, start)
  let to = Math.max(main.to, start)
  // With an end inside a code block nothing is replaced: that would cut the code in two.
  const inside = [from, to].find((pos) => outsideCode(view.state, pos) !== pos)
  if (inside !== undefined) from = to = outsideCode(view.state, inside)
  const before = from > 0 && doc.sliceString(from - 1, from) !== '\n' ? '\n' : ''
  const after = to >= doc.length || doc.sliceString(to, to + 1) !== '\n' ? '\n' : ''
  const insert = before + text + after
  view.dispatch({
    changes: { from, to, insert },
    // Just past the newline after the closing fence, whether it was appended or already there.
    selection: { anchor: from + before.length + text.length + 1 },
    scrollIntoView: true,
  })
}

export default function NoteEditor({ value, onChange, apiRef, onOpenTool, onOpenLink, linkNotes, extensions, label, onReady, onCursorLine, onImages, imageUrl }) {
  const hostRef = useRef(null)
  const viewRef = useRef(null)
  const onChangeRef = useRef(onChange)
  const onOpenToolRef = useRef(onOpenTool)
  const onOpenLinkRef = useRef(onOpenLink)
  const linkNotesRef = useRef(linkNotes)
  const onImagesRef = useRef(onImages)
  const imageUrlRef = useRef(imageUrl)
  const initialRef = useRef({ value, extensions, label, canOpenTool: Boolean(onOpenTool), canAddImages: Boolean(onImages) })
  const emittedRef = useRef([])
  const onReadyRef = useRef(onReady)
  const onCursorLineRef = useRef(onCursorLine)
  const lastCursorRef = useRef(null)

  useEffect(() => {
    onChangeRef.current = onChange
    onOpenToolRef.current = onOpenTool
    onOpenLinkRef.current = onOpenLink
    linkNotesRef.current = linkNotes
    onImagesRef.current = onImages
    imageUrlRef.current = imageUrl
    onReadyRef.current = onReady
    onCursorLineRef.current = onCursorLine
  })

  useEffect(() => {
    const { value: initial, extensions: extra, label: initialLabel, canOpenTool, canAddImages } = initialRef.current
    // Called only when the cursor's line number or that line's text differs from the last report.
    const reportCursorLine = (state) => {
      const line = state.doc.lineAt(state.selection.main.head)
      const last = lastCursorRef.current
      if (last && last.line === line.number && last.text === line.text) return
      lastCursorRef.current = { line: line.number, text: line.text }
      onCursorLineRef.current?.(line.number, line.text)
    }
    const view = new EditorView({
      parent: hostRef.current,
      state: EditorState.create({
        doc: initial,
        extensions: [
          markdownLanguage,
          keymap.of(markdownKeymap),
          codeFont,
          livePreview,
          wikiLinks((target) => onOpenLinkRef.current?.(target)),
          taskCheckboxes(),
          noteImages((name) => imageUrlRef.current?.(name)),
          canAddImages ? imageInput((files) => onImagesRef.current?.(files)) : [],
          toolBlocks(),
          canOpenTool ? openToolHandler.of((slug) => onOpenToolRef.current?.(slug)) : [],
          autocompletion({ override: [linkCompletionSource(() => linkNotesRef.current || [])] }),
          history(),
          keymap.of([...defaultKeymap, ...historyKeymap, indentWithTab]),
          EditorView.lineWrapping,
          theme,
          EditorView.contentAttributes.of({ 'aria-label': initialLabel, 'aria-multiline': 'true' }),
          EditorView.updateListener.of((update) => {
            if (update.docChanged && !update.transactions.some((tr) => tr.annotation(silent))) {
              const text = update.state.doc.toString()
              const emitted = emittedRef.current
              emitted.push(text)
              if (emitted.length > MAX_UNECHOED) emitted.shift()
              onChangeRef.current(text)
            }
            if (update.docChanged || update.selectionSet) reportCursorLine(update.state)
          }),
          ...(extra || []),
        ],
      }),
    })
    viewRef.current = view
    lastCursorRef.current = null
    reportCursorLine(view.state)
    return () => {
      view.destroy()
      viewRef.current = null
    }
  }, [])

  // A value the editor emitted itself is an echo, even a stale one that arrives after newer typing.
  // Only a value it never emitted is an outside change and replaces the doc.
  useEffect(() => {
    const view = viewRef.current
    if (!view) return
    const emitted = emittedRef.current
    // Values arrive in the order they were emitted, so match the oldest copy first.
    const echo = emitted.indexOf(value)
    if (echo !== -1) {
      emitted.splice(0, echo + 1)
      return
    }
    emitted.length = 0
    if (view.state.doc.toString() === value) return
    view.dispatch({
      changes: { from: 0, to: view.state.doc.length, insert: value },
      annotations: [silent.of(true), Transaction.addToHistory.of(false)],
    })
  }, [value])

  // Runs after the refs above update, so the redraw sees the new URLs.
  useEffect(() => {
    viewRef.current?.dispatch({ effects: imagesChanged.of(null) })
  }, [imageUrl])

  useEffect(() => {
    if (!apiRef) return undefined
    apiRef.current = {
      insertText: (text) => viewRef.current && insertAsBlock(viewRef.current, text),
      // Every `from` becomes `to`, outside the undo history: undoing must not bring back a
      // reference to something that is gone. Returns how many there were.
      replaceAll: (from, to) => {
        const view = viewRef.current
        if (!view) return 0
        const changes = []
        const text = view.state.doc.toString()
        for (let at = text.indexOf(from); at !== -1; at = text.indexOf(from, at + from.length)) {
          changes.push({ from: at, to: at + from.length, insert: to })
        }
        if (changes.length) view.dispatch({ changes, annotations: Transaction.addToHistory.of(false) })
        return changes.length
      },
      focus: () => viewRef.current?.focus(),
      selectRange: (from, to, { scrollTo } = {}) => {
        const view = viewRef.current
        if (!view) return
        const length = view.state.doc.length
        const clamp = (n) => Math.max(0, Math.min(length, Number.isFinite(n) ? n : 0))
        view.dispatch(scrollTo === undefined
          ? { selection: { anchor: clamp(from), head: clamp(to) }, scrollIntoView: true }
          : {
            selection: { anchor: clamp(from), head: clamp(to) },
            effects: EditorView.scrollIntoView(clamp(scrollTo), { y: 'center' }),
          })
        view.focus()
      },
      selectedText: () => {
        const view = viewRef.current
        if (!view) return ''
        const { from, to } = view.state.selection.main
        const text = view.state.sliceDoc(from, to)
        return text.includes('\n') ? '' : text
      },
    }
    onReadyRef.current?.()
    return () => {
      apiRef.current = null
    }
  }, [apiRef])

  return <div className="rb-note__editor" ref={hostRef} />
}
