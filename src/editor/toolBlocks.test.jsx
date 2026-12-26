/* @vitest-environment jsdom */
import React from 'react'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { undo } from '@codemirror/commands'
import { EditorView } from '@codemirror/view'
import NoteEditor from './NoteEditor.jsx'
import { getEditorText, getEditorView } from './editorTestUtils.js'
import { setAdapters } from '../blocks/adapters.js'
import jwtAdapter from '../blocks/adapters/jwt.js'
import { findToolBlocks } from '../blocks/findToolBlocks.js'
import { parseBlockBody, serializeBlock } from '../blocks/blockFormat.js'
import { writeBlock } from './toolBlocks.jsx'

const LABEL = 'Note text'

const testJwt = {
  slug: 'jwt',
  fields: [{ name: 'token', label: 'Token', kind: 'text' }],
  defaults: { token: '' },
  run: ({ token }) => (token === 'bad' ? { error: 'Token is bad' } : { output: String(token).toUpperCase() }),
}

const JWT_BLOCK = serializeBlock('jwt', { input: { token: 'abc' }, output: 'ABC' })
const noteWith = (block) => `intro\n\n${block}\n\nend`

function mount(doc) {
  render(<NoteEditor value={doc} onChange={() => {}} label={LABEL} />)
  return getEditorView(LABEL)
}

const dispatch = (view, spec) => act(() => { view.dispatch(spec) })
const blockAt = (view, index = 0) => findToolBlocks(view.state)[index]

beforeEach(() => setAdapters({ jwt: testJwt }))
afterEach(() => {
  cleanup()
  setAdapters({})
})

describe('tool blocks', () => {
  it('shows a card instead of the fence text', () => {
    const view = mount(noteWith(JWT_BLOCK))
    const text = view.contentDOM.textContent
    expect(text).not.toContain('tool:jwt')
    expect(text).not.toContain('token: abc')
    expect(text).toContain('JWT Debugger')
    expect(text).toContain('intro')
    expect(text).toContain('end')
    expect(screen.getByLabelText('Token').value).toBe('abc')
    expect(screen.getByText('ABC')).toBeTruthy()
  })

  it('cursor inside shows the raw text', () => {
    const view = mount(noteWith(JWT_BLOCK))
    dispatch(view, { selection: { anchor: blockAt(view).bodyFrom } })
    expect(view.contentDOM.textContent).toContain('token: abc')
    expect(view.contentDOM.querySelector('.rb-block')).toBeNull()
    dispatch(view, { selection: { anchor: 0 } })
    expect(view.contentDOM.querySelector('.rb-block')).not.toBeNull()
    expect(view.contentDOM.textContent).not.toContain('token: abc')
  })

  it('Edit source moves the cursor into the block', () => {
    const view = mount(noteWith(JWT_BLOCK))
    const { bodyFrom } = blockAt(view)
    act(() => { fireEvent.click(screen.getByRole('button', { name: 'Edit source' })) })
    expect(view.state.selection.main.head).toBe(bodyFrom)
    expect(view.contentDOM.querySelector('.rb-block')).toBeNull()
    expect(view.contentDOM.textContent).toContain('token: abc')
  })

  it('shows the card of a block the note starts with', () => {
    const view = mount(`${JWT_BLOCK}\n\nend`)
    expect(view.state.selection.main.head).toBe(0)
    expect(view.contentDOM.querySelectorAll('.rb-block')).toHaveLength(1)
    dispatch(view, { selection: { anchor: 1 } })
    expect(view.contentDOM.querySelector('.rb-block')).toBeNull()
  })

  it('keeps the card of the block just below the cursor', () => {
    const view = mount(`${JWT_BLOCK}\n${JWT_BLOCK}\n`)
    dispatch(view, { selection: { anchor: blockAt(view, 1).from } })
    expect(view.contentDOM.querySelectorAll('.rb-block')).toHaveLength(2)
  })

  it('gives text typed or pasted before a block its own line', () => {
    const doc = `${JWT_BLOCK}\n`
    const view = mount(doc)
    const type = new InputEvent('beforeinput', { inputType: 'insertText', data: 'x', bubbles: true, cancelable: true })
    act(() => { view.contentDOM.dispatchEvent(type) })
    expect(type.defaultPrevented).toBe(true)
    expect(getEditorText(LABEL)).toBe(`x\n${doc}`)
    expect(view.state.selection.main.head).toBe(1)
    expect(view.contentDOM.querySelectorAll('.rb-block')).toHaveLength(1)
    act(() => { undo(view) })
    expect(getEditorText(LABEL)).toBe(doc)
    act(() => { view.dispatch({ ...view.state.replaceSelection('a\nb'), userEvent: 'input.paste' }) })
    expect(getEditorText(LABEL)).toBe(`a\nb\n${doc}`)
    expect(view.state.selection.main.head).toBe(3)
  })

  it('Enter before a block adds one line only', () => {
    const view = mount(`${JWT_BLOCK}\n`)
    act(() => { view.dispatch({ ...view.state.replaceSelection('\n'), userEvent: 'input' }) })
    expect(getEditorText(LABEL)).toBe(`\n${JWT_BLOCK}\n`)
  })

  it('Delete before a block selects it first', () => {
    const view = mount(`${JWT_BLOCK}\nend`)
    fireEvent.keyDown(view.contentDOM, { key: 'Delete', keyCode: 46 })
    expect(getEditorText(LABEL)).toBe(`${JWT_BLOCK}\nend`)
    expect(view.state.selection.main.from).toBe(0)
    expect(view.state.selection.main.to).toBe(JWT_BLOCK.length)
    fireEvent.keyDown(view.contentDOM, { key: 'Delete', keyCode: 46 })
    expect(getEditorText(LABEL)).toBe('\nend')
  })

  it('undoes quick typing in a field as one step', () => {
    const doc = noteWith(JWT_BLOCK)
    const view = mount(doc)
    for (const value of ['abcd', 'abcde', 'abcdef']) {
      act(() => { fireEvent.change(screen.getByLabelText('Token'), { target: { value } }) })
    }
    act(() => { undo(view) })
    expect(getEditorText(LABEL)).toBe(doc)
  })

  it('unknown slug shows a message and leaves the text', () => {
    const doc = noteWith('```tool:nope\ninput: {x: 1}   # keep me\n```')
    const view = mount(doc)
    expect(screen.getByText('Unknown tool block "nope"')).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Edit source' })).toBeTruthy()
    expect(view.contentDOM.textContent).not.toContain('keep me')
    expect(getEditorText(LABEL)).toBe(doc)
  })

  it('malformed YAML shows the error and leaves the text', () => {
    const doc = noteWith('```tool:jwt\ninput: [unclosed\n```')
    const view = mount(doc)
    expect(view.contentDOM.textContent).toContain('Block text is not valid YAML')
    expect(screen.queryByLabelText('Token')).toBeNull()
    expect(screen.getByRole('button', { name: 'Edit source' })).toBeTruthy()
    expect(getEditorText(LABEL)).toBe(doc)
  })

  it('YAML that is not a mapping shows the error and leaves the text', () => {
    const doc = noteWith('```tool:jwt\n- a\n- b\n```')
    mount(doc)
    expect(screen.getByText('Block text must be a mapping')).toBeTruthy()
    expect(getEditorText(LABEL)).toBe(doc)
  })

  it('known tool without an adapter shows the fallback', () => {
    const doc = noteWith('```tool:hash\n```')
    mount(doc)
    expect(screen.getByText("This tool has no saved form, so its input is not saved in the note.")).toBeTruthy()
    expect(screen.getByText('Hash Generator')).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Edit source' })).toBeTruthy()
    expect(getEditorText(LABEL)).toBe(doc)
  })

  it('writes to the block at its current position', () => {
    const view = mount(noteWith(JWT_BLOCK))
    dispatch(view, { changes: { from: 0, insert: 'abc\n' } })
    const card = view.contentDOM.querySelector('.rb-block')
    expect(view.posAtDOM(card)).toBe(blockAt(view).from)
    act(() => { fireEvent.change(screen.getByLabelText('Token'), { target: { value: 'xyz' } }) })
    const text = getEditorText(LABEL)
    expect(text.startsWith('abc\nintro\n\n')).toBe(true)
    expect(text.endsWith('\n\nend')).toBe(true)
    expect(parseBlockBody(blockAt(view).body)).toEqual({ ok: true, input: { token: 'xyz' }, output: 'XYZ' })
    expect(screen.getByLabelText('Token').value).toBe('xyz')
    expect(screen.getByText('XYZ')).toBeTruthy()
  })

  it('keeps extra input keys when a field changes', () => {
    const view = mount(noteWith(serializeBlock('jwt', { input: { token: 'a', note: 'keep' }, output: '' })))
    act(() => { fireEvent.change(screen.getByLabelText('Token'), { target: { value: 'b' } }) })
    expect(parseBlockBody(blockAt(view).body)).toEqual({ ok: true, input: { token: 'b', note: 'keep' }, output: 'B' })
  })

  it('an adapter error is shown and saves an empty output', () => {
    const view = mount(noteWith(JWT_BLOCK))
    act(() => { fireEvent.change(screen.getByLabelText('Token'), { target: { value: 'bad' } }) })
    expect(screen.getByText('Token is bad')).toBeTruthy()
    expect(parseBlockBody(blockAt(view).body)).toEqual({ ok: true, input: { token: 'bad' }, output: '' })
  })

  it('undo reverts a block write', () => {
    const doc = noteWith(JWT_BLOCK)
    const view = mount(doc)
    act(() => { fireEvent.change(screen.getByLabelText('Token'), { target: { value: 'xyz' } }) })
    expect(getEditorText(LABEL)).not.toBe(doc)
    act(() => { undo(view) })
    expect(getEditorText(LABEL)).toBe(doc)
  })

  it('undo after typing above reverts the block write first', () => {
    const doc = noteWith(JWT_BLOCK)
    const view = mount(doc)
    dispatch(view, { changes: { from: 0, insert: 'abc\n' } })
    act(() => { fireEvent.change(screen.getByLabelText('Token'), { target: { value: 'xyz' } }) })
    act(() => { undo(view) })
    expect(getEditorText(LABEL)).toBe(`abc\n${doc}`)
  })

  it('typing elsewhere does not remount the card', () => {
    const view = mount(noteWith(JWT_BLOCK))
    const input = screen.getByLabelText('Token')
    act(() => { input.focus() })
    expect(document.activeElement).toBe(input)
    dispatch(view, { changes: { from: 0, insert: 'abc\n' } })
    expect(input.isConnected).toBe(true)
    expect(document.activeElement).toBe(input)
  })

  it('writing a field keeps the same input element', () => {
    mount(noteWith(JWT_BLOCK))
    const input = screen.getByLabelText('Token')
    act(() => { input.focus() })
    act(() => { fireEvent.change(input, { target: { value: 'q' } }) })
    expect(screen.getByLabelText('Token')).toBe(input)
    expect(document.activeElement).toBe(input)
  })
})

describe('registered adapters', () => {
  it('jwt block decodes and saves output', () => {
    setAdapters({ jwt: jwtAdapter })
    const b64 = (o) => btoa(JSON.stringify(o)).replace(/=+$/, '')
    const token = `${b64({ alg: 'HS256', typ: 'JWT' })}.${b64({ sub: '1' })}.sig`
    const view = mount(noteWith(serializeBlock('jwt', { input: { token: '' }, output: '' })))
    act(() => { fireEvent.change(screen.getByLabelText('Token'), { target: { value: token } }) })
    const parsed = parseBlockBody(blockAt(view).body)
    expect(parsed.ok).toBe(true)
    expect(parsed.input.token).toBe(token)
    expect(parsed.output.startsWith('Header\n')).toBe(true)
  })
})

describe('embedded tools', () => {
  it('tool without an adapter embeds the tool', async () => {
    document.title = 'Rootbook'
    const doc = noteWith('```tool:hash\n```')
    const view = mount(doc)
    expect(await screen.findByRole('button', { name: 'Generate Hash' })).toBeTruthy()
    expect(view.contentDOM.textContent).toContain("This tool has no saved form, so its input is not saved in the note.")
    expect(document.title).toBe('Rootbook')
    expect(getEditorText(LABEL)).toBe(doc)
  })
})

describe('writeBlock', () => {
  it('returns false and changes nothing when no block starts there', () => {
    const doc = noteWith(JWT_BLOCK)
    const view = mount(doc)
    let result
    act(() => { result = writeBlock(view, blockAt(view).from + 1, { input: {}, output: 'x' }) })
    expect(result).toBe(false)
    expect(getEditorText(LABEL)).toBe(doc)
  })

  it('never rewrites a block it cannot read', () => {
    const doc = noteWith('```tool:jwt\ninput: [unclosed\n```\n\n```tool:nope\n```')
    const view = mount(doc)
    for (const block of findToolBlocks(view.state)) {
      let result
      act(() => { result = writeBlock(view, block.from, { input: {}, output: 'x' }) })
      expect(result).toBe(false)
    }
    expect(getEditorText(LABEL)).toBe(doc)
  })

  it('tags the write as typing in a tool', () => {
    const transactions = []
    const spy = EditorView.updateListener.of((update) => transactions.push(...update.transactions))
    render(<NoteEditor value={noteWith(JWT_BLOCK)} onChange={() => {}} label={LABEL} extensions={[spy]} />)
    const view = getEditorView(LABEL)
    act(() => { writeBlock(view, blockAt(view).from, { input: { token: 'z' }, output: 'Z' }) })
    expect(transactions.filter((tr) => tr.docChanged).map((tr) => tr.isUserEvent('input.type.tool'))).toEqual([true])
  })
})

describe('Open in tab', () => {
  it('calls the latest onOpenTool with the block slug', () => {
    const calls = []
    const { rerender } = render(
      <NoteEditor value={noteWith(JWT_BLOCK)} onChange={() => {}} onOpenTool={(slug) => calls.push(['first', slug])} label={LABEL} />,
    )
    rerender(
      <NoteEditor value={noteWith(JWT_BLOCK)} onChange={() => {}} onOpenTool={(slug) => calls.push(['second', slug])} label={LABEL} />,
    )
    const button = screen.getByRole('button', { name: 'Open in tab' })
    expect(button.disabled).toBe(false)
    act(() => { fireEvent.click(button) })
    expect(calls).toEqual([['second', 'jwt']])
  })

  it('is disabled when the editor has no onOpenTool', () => {
    mount(noteWith(JWT_BLOCK))
    expect(screen.getByRole('button', { name: 'Open in tab' }).disabled).toBe(true)
  })
})
