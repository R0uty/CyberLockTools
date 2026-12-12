import React, { useEffect, useRef } from 'react'
import { Annotation, Compartment, EditorState, Transaction } from '@codemirror/state'
import { EditorView, keymap } from '@codemirror/view'
import { HighlightStyle, syntaxHighlighting } from '@codemirror/language'
import { markdownKeymap, markdownLanguage } from '@codemirror/lang-markdown'
import { livePreview } from './livePreview'
import { wikiLinks } from './wikiLinks'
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
    fontFamily: "'IBM Plex Sans', sans-serif",
    fontSize: '16px',
  },
  '&.cm-focused': { outline: '2px solid var(--blue)', outlineOffset: '-2px' },
  '.cm-scroller': { fontFamily: 'inherit', lineHeight: '1.6', overflow: 'auto' },
  '.cm-content': { caretColor: 'var(--blue)', padding: '16px 24px' },
  '.cm-line': { padding: '0' },
  '.cm-cursor, .cm-dropCursor': { borderLeftColor: 'var(--blue)' },
  '.cm-selectionBackground, &.cm-focused > .cm-scroller > .cm-selectionLayer .cm-selectionBackground': {
    backgroundColor: 'var(--grid)',
  },
})

const codeFont = syntaxHighlighting(
  HighlightStyle.define([
    { tag: tags.monospace, fontFamily: "'IBM Plex Mono', monospace", fontSize: '13px' },
  ]),
)

function insertAsBlock(view, text) {
  const { from, to } = view.state.selection.main
  const doc = view.state.doc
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

export default function NoteEditor({ value, onChange, apiRef, onOpenTool, onOpenLink, linkNotes, extensions, label }) {
  const hostRef = useRef(null)
  const viewRef = useRef(null)
  const onChangeRef = useRef(onChange)
  const onOpenToolRef = useRef(onOpenTool)
  const onOpenLinkRef = useRef(onOpenLink)
  const linkNotesRef = useRef(linkNotes)
  const initialRef = useRef({ value, extensions, label, canOpenTool: Boolean(onOpenTool) })
  const emittedRef = useRef([])

  useEffect(() => {
    onChangeRef.current = onChange
    onOpenToolRef.current = onOpenTool
    onOpenLinkRef.current = onOpenLink
    linkNotesRef.current = linkNotes
  })

  useEffect(() => {
    const { value: initial, extensions: extra, label: initialLabel, canOpenTool } = initialRef.current
    const completion = new Compartment()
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
          toolBlocks(),
          canOpenTool ? openToolHandler.of((slug) => onOpenToolRef.current?.(slug)) : [],
          completion.of([]),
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
          }),
          ...(extra || []),
        ],
      }),
    })
    viewRef.current = view
    let cancelled = false
    // Loaded after mount so it stays out of the editor chunk. Without it the editor just has no completion.
    import('@codemirror/autocomplete')
      .then(({ autocompletion }) => {
        if (cancelled || viewRef.current !== view) return
        view.dispatch({
          effects: completion.reconfigure(
            autocompletion({ override: [linkCompletionSource(() => linkNotesRef.current || [])] }),
          ),
        })
      })
      .catch(() => {})
    return () => {
      cancelled = true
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

  useEffect(() => {
    if (!apiRef) return undefined
    apiRef.current = {
      insertText: (text) => viewRef.current && insertAsBlock(viewRef.current, text),
      focus: () => viewRef.current?.focus(),
    }
    return () => {
      apiRef.current = null
    }
  }, [apiRef])

  return <div className="rb-note__editor" ref={hostRef} />
}
