import React, { useEffect, useRef } from 'react'
import { Annotation, EditorState } from '@codemirror/state'
import { EditorView, keymap } from '@codemirror/view'
import { HighlightStyle, syntaxHighlighting } from '@codemirror/language'
import { markdownKeymap, markdownLanguage } from '@codemirror/lang-markdown'
import { tags } from '@lezer/highlight'
import { defaultKeymap, history, historyKeymap, indentWithTab } from '@codemirror/commands'

const silent = Annotation.define()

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
    selection: { anchor: from + insert.length },
    scrollIntoView: true,
  })
}

export default function NoteEditor({ value, onChange, apiRef, extensions, label }) {
  const hostRef = useRef(null)
  const viewRef = useRef(null)
  const onChangeRef = useRef(onChange)
  const initialRef = useRef({ value, extensions, label })

  useEffect(() => {
    onChangeRef.current = onChange
  })

  useEffect(() => {
    const { value: initial, extensions: extra, label: initialLabel } = initialRef.current
    const view = new EditorView({
      parent: hostRef.current,
      state: EditorState.create({
        doc: initial,
        extensions: [
          markdownLanguage,
          keymap.of(markdownKeymap),
          codeFont,
          history(),
          keymap.of([...defaultKeymap, ...historyKeymap, indentWithTab]),
          EditorView.lineWrapping,
          theme,
          EditorView.contentAttributes.of({ 'aria-label': initialLabel, 'aria-multiline': 'true' }),
          EditorView.updateListener.of((update) => {
            if (update.docChanged && !update.transactions.some((tr) => tr.annotation(silent))) {
              onChangeRef.current(update.state.doc.toString())
            }
          }),
          ...(extra || []),
        ],
      }),
    })
    viewRef.current = view
    return () => {
      view.destroy()
      viewRef.current = null
    }
  }, [])

  useEffect(() => {
    const view = viewRef.current
    if (!view || view.state.doc.toString() === value) return
    view.dispatch({
      changes: { from: 0, to: view.state.doc.length, insert: value },
      annotations: silent.of(true),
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
