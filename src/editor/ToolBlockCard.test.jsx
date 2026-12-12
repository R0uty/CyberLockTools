/* @vitest-environment jsdom */
import React from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import NoteEditor from './NoteEditor.jsx'
import ToolBlockCard from './ToolBlockCard.jsx'
import { getEditorText, getEditorView } from './editorTestUtils.js'
import { ADAPTER_LOADERS, setAdapters } from '../blocks/adapters.js'
import { findToolBlocks } from '../blocks/findToolBlocks.js'
import { parseBlockBody, serializeBlock } from '../blocks/blockFormat.js'

const LABEL = 'Note text'
const noteWith = (block) => `intro\n\n${block}\n\nend`
const blockAt = (view) => findToolBlocks(view.state)[0]
const savedBlock = (view) => parseBlockBody(blockAt(view).body)

function mount(doc) {
  render(<NoteEditor value={doc} onChange={() => {}} label={LABEL} />)
  return getEditorView(LABEL)
}

// A promise whose settling the test controls.
function deferred() {
  let resolve
  let reject
  const promise = new Promise((res, rej) => {
    resolve = res
    reject = rej
  })
  return { promise, resolve, reject }
}

const stubbedLoaders = []
function stubLoader(slug, loader) {
  stubbedLoaders.push([slug, ADAPTER_LOADERS[slug]])
  ADAPTER_LOADERS[slug] = loader
}

afterEach(() => {
  cleanup()
  for (const [slug, loader] of stubbedLoaders.splice(0).reverse()) {
    if (loader) ADAPTER_LOADERS[slug] = loader
    else delete ADAPTER_LOADERS[slug]
  }
  setAdapters(null)
})

describe('field kinds', () => {
  const adapter = {
    slug: 'jwt',
    fields: [
      { name: 'flag', label: 'Flag', kind: 'checkbox' },
      { name: 'n', label: 'Count', kind: 'number' },
      { name: 'note', label: 'Note', kind: 'text' },
    ],
    defaults: { flag: false, n: 3, note: '' },
    run: ({ flag, n }) => ({ output: `${flag}:${n}` }),
  }

  it('checkbox field saves a boolean', () => {
    setAdapters({ jwt: adapter })
    const view = mount(noteWith(serializeBlock('jwt', { input: {}, output: '' })))
    const box = screen.getByLabelText('Flag')
    expect(box.checked).toBe(false)
    act(() => { fireEvent.click(box) })
    expect(savedBlock(view)).toEqual({ ok: true, input: { flag: true }, output: 'true:3' })
    expect(blockAt(view).body).toContain('flag: true')
    expect(blockAt(view).body).not.toContain('"true"')
    expect(screen.getByLabelText('Flag').checked).toBe(true)
  })

  it('number field saves a number', () => {
    setAdapters({ jwt: adapter })
    const view = mount(noteWith(serializeBlock('jwt', { input: {}, output: '' })))
    expect(screen.getByLabelText('Count').value).toBe('3')
    act(() => { fireEvent.change(screen.getByLabelText('Count'), { target: { value: '12' } }) })
    expect(savedBlock(view)).toEqual({ ok: true, input: { n: 12 }, output: 'false:12' })
    // A YAML number, not the string '12' (the key itself is quoted because `n` is a YAML 1.1 boolean).
    expect(blockAt(view).body).toContain("'n': 12\n")
  })

  it('a cleared number field stays empty while typing', () => {
    setAdapters({ jwt: adapter })
    const view = mount(noteWith(serializeBlock('jwt', { input: { n: 12 }, output: 'false:12' })))
    const count = screen.getByLabelText('Count')
    act(() => { fireEvent.change(count, { target: { value: '' } }) })
    expect(screen.getByLabelText('Count').value).toBe('')
    expect(savedBlock(view)).toEqual({ ok: true, input: { n: 12 }, output: 'false:12' })
    act(() => { fireEvent.change(count, { target: { value: '5' } }) })
    expect(screen.getByLabelText('Count').value).toBe('5')
    expect(savedBlock(view)).toEqual({ ok: true, input: { n: 5 }, output: 'false:5' })
  })

  it('an empty number field saves the default on blur', () => {
    setAdapters({ jwt: adapter })
    const view = mount(noteWith(serializeBlock('jwt', { input: { n: 12 }, output: 'false:12' })))
    const count = screen.getByLabelText('Count')
    act(() => { fireEvent.change(count, { target: { value: '' } }) })
    act(() => { fireEvent.blur(count) })
    expect(savedBlock(view)).toEqual({ ok: true, input: { n: 3 }, output: 'false:3' })
    expect(screen.getByLabelText('Count').value).toBe('3')
  })

  it('a negative number can be typed', () => {
    setAdapters({ jwt: adapter })
    const view = mount(noteWith(serializeBlock('jwt', { input: {}, output: '' })))
    const count = screen.getByLabelText('Count')
    act(() => { fireEvent.change(count, { target: { value: '' } }) })
    act(() => { fireEvent.change(count, { target: { value: '-' } }) })
    expect(savedBlock(view)).toEqual({ ok: true, input: {}, output: '' })
    act(() => { fireEvent.change(count, { target: { value: '-3' } }) })
    expect(savedBlock(view)).toEqual({ ok: true, input: { n: -3 }, output: 'false:-3' })
  })

  it('hand-edited wrong types display without crashing', () => {
    const runs = []
    setAdapters({ jwt: { ...adapter, run: (input) => { runs.push(input); return adapter.run(input) } } })
    const doc = noteWith(serializeBlock('jwt', { input: { flag: 'yes', n: 'abc' }, output: '' }))
    const view = mount(doc)
    expect(screen.getByLabelText('Flag').checked).toBe(false)
    expect(screen.getByLabelText('Count').value).toBe('')
    expect(getEditorText(LABEL)).toBe(doc)

    // The run sees what the fields show; the note keeps the raw values until those fields are edited.
    act(() => { fireEvent.change(screen.getByLabelText('Note'), { target: { value: 'x' } }) })
    expect(runs.at(-1)).toEqual({ flag: false, n: 3, note: 'x' })
    expect(savedBlock(view)).toEqual({ ok: true, input: { flag: 'yes', n: 'abc', note: 'x' }, output: 'false:3' })
    act(() => { fireEvent.click(screen.getByLabelText('Flag')) })
    expect(savedBlock(view)).toEqual({ ok: true, input: { flag: true, n: 'abc', note: 'x' }, output: 'true:3' })
    expect(blockAt(view).body).toContain('flag: true')
  })
})

describe('secret fields', () => {
  const adapter = {
    slug: 'jwt',
    fields: [
      { name: 'text', label: 'Text', kind: 'text' },
      { name: 'key', label: 'Key', kind: 'text', secret: true },
    ],
    defaults: { text: '', key: '' },
    run: ({ text, key }) => ({ output: `${text}:${key.length}` }),
  }

  it('secret field is never written', () => {
    setAdapters({ jwt: adapter })
    const view = mount(noteWith(serializeBlock('jwt', { input: { text: 'a' }, output: '' })))
    const key = screen.getByLabelText('Key')
    expect(key.type).toBe('password')
    expect(key.getAttribute('autocomplete')).toBe('off')
    act(() => { fireEvent.change(key, { target: { value: 'hunter2' } }) })
    expect(screen.getByLabelText('Key').value).toBe('hunter2')
    expect(savedBlock(view)).toEqual({ ok: true, input: { text: 'a' }, output: 'a:7' })
    act(() => { fireEvent.change(screen.getByLabelText('Text'), { target: { value: 'b' } }) })
    expect(savedBlock(view)).toEqual({ ok: true, input: { text: 'b' }, output: 'b:7' })
    expect(getEditorText(LABEL)).not.toContain('hunter2')

    // Moving the cursor into the block and out again remounts the card.
    act(() => { view.dispatch({ selection: { anchor: blockAt(view).bodyFrom } }) })
    act(() => { view.dispatch({ selection: { anchor: 0 } }) })
    expect(screen.getByLabelText('Key').value).toBe('')
    expect(screen.getByText('Not saved in the note')).toBeTruthy()
    expect(screen.getByText('b:7')).toBeTruthy()
  })

  it('a secret typed into the note by hand is dropped on the next write', () => {
    setAdapters({ jwt: adapter })
    const view = mount(noteWith(serializeBlock('jwt', { input: { text: 'a', key: 'leak' }, output: '' })))
    expect(screen.getByLabelText('Key').value).toBe('')
    act(() => { fireEvent.change(screen.getByLabelText('Text'), { target: { value: 'b' } }) })
    expect(savedBlock(view)).toEqual({ ok: true, input: { text: 'b' }, output: 'b:0' })
  })
})

describe('async runs', () => {
  const asyncAdapter = (run) => ({
    slug: 'jwt',
    fields: [{ name: 'text', label: 'Text', kind: 'text' }],
    defaults: { text: '' },
    run,
  })

  it('async run writes when it resolves', async () => {
    const pending = deferred()
    setAdapters({ jwt: asyncAdapter(() => pending.promise) })
    const view = mount(noteWith(serializeBlock('jwt', { input: { text: '' }, output: '' })))
    act(() => { fireEvent.change(screen.getByLabelText('Text'), { target: { value: 'abc' } }) })
    expect(screen.getByLabelText('Text').value).toBe('abc')
    expect(savedBlock(view)).toEqual({ ok: true, input: { text: 'abc' }, output: '' })
    await act(async () => { pending.resolve({ output: 'x' }) })
    expect(savedBlock(view)).toEqual({ ok: true, input: { text: 'abc' }, output: 'x' })
    expect(screen.getByText('x')).toBeTruthy()
  })

  it('a rejected async run shows the error', async () => {
    const pending = deferred()
    setAdapters({ jwt: asyncAdapter(() => pending.promise) })
    const view = mount(noteWith(serializeBlock('jwt', { input: { text: '' }, output: '' })))
    act(() => { fireEvent.change(screen.getByLabelText('Text'), { target: { value: 'abc' } }) })
    await act(async () => { pending.reject(new Error('Run failed')) })
    expect(screen.getByText('Run failed')).toBeTruthy()
    expect(savedBlock(view)).toEqual({ ok: true, input: { text: 'abc' }, output: '' })
  })

  it('stale async result is dropped', async () => {
    const runs = {}
    setAdapters({ jwt: asyncAdapter(({ text }) => (runs[text] = deferred()).promise) })
    const view = mount(noteWith(serializeBlock('jwt', { input: { text: '' }, output: '' })))
    act(() => { fireEvent.change(screen.getByLabelText('Text'), { target: { value: 'a' } }) })
    act(() => { fireEvent.change(screen.getByLabelText('Text'), { target: { value: 'ab' } }) })
    await act(async () => { runs.ab.resolve({ output: 'second' }) })
    await act(async () => { runs.a.resolve({ output: 'first' }) })
    expect(savedBlock(view)).toEqual({ ok: true, input: { text: 'ab' }, output: 'second' })
  })

  it('a pending result does not overwrite a change made outside the card', async () => {
    const pending = deferred()
    setAdapters({ jwt: asyncAdapter(() => pending.promise) })
    const view = mount(noteWith(serializeBlock('jwt', { input: { text: '' }, output: '' })))
    act(() => { fireEvent.change(screen.getByLabelText('Text'), { target: { value: 'abc' } }) })
    const block = blockAt(view)
    const outside = serializeBlock('jwt', { input: { text: 'outside' }, output: 'kept' })
    act(() => { view.dispatch({ changes: { from: block.from, to: block.to, insert: outside } }) })
    expect(screen.getByLabelText('Text').value).toBe('outside')
    const before = view.state.doc.toString()
    await act(async () => { pending.resolve({ output: 'x' }) })
    expect(view.state.doc.toString()).toBe(before)
  })

  it('a later synchronous result is not overwritten by an earlier async one', async () => {
    const pending = deferred()
    setAdapters({ jwt: asyncAdapter(({ text }) => (text ? pending.promise : { output: '' })) })
    const view = mount(noteWith(serializeBlock('jwt', { input: { text: '' }, output: '' })))
    act(() => { fireEvent.change(screen.getByLabelText('Text'), { target: { value: 'a' } }) })
    act(() => { fireEvent.change(screen.getByLabelText('Text'), { target: { value: '' } }) })
    await act(async () => { pending.resolve({ output: 'stale' }) })
    expect(savedBlock(view)).toEqual({ ok: true, input: { text: '' }, output: '' })
  })

  it('async result for an unmounted card is dropped', async () => {
    const pending = deferred()
    const errors = vi.spyOn(console, 'error')
    setAdapters({ jwt: asyncAdapter(() => pending.promise) })
    const view = mount(noteWith(serializeBlock('jwt', { input: { text: '' }, output: '' })))
    act(() => { fireEvent.change(screen.getByLabelText('Text'), { target: { value: 'abc' } }) })
    const before = view.state.doc.toString()
    await act(async () => { view.destroy() })
    await act(async () => { pending.resolve({ output: 'x' }) })
    expect(view.state.doc.toString()).toBe(before)
    expect(errors).not.toHaveBeenCalled()
    errors.mockRestore()
  })
})

describe('async runs after the card is gone', () => {
  it('an unmounted card does not report its pending result', async () => {
    const pending = deferred()
    setAdapters({
      jwt: { slug: 'jwt', fields: [{ name: 'text', label: 'Text', kind: 'text' }], defaults: { text: '' }, run: () => pending.promise },
    })
    const writes = []
    const { unmount } = render(
      <ToolBlockCard slug="jwt" parsed={{ ok: true, input: { text: '' }, output: '' }} onChange={(data) => writes.push(data)} onEditSource={() => {}} />,
    )
    act(() => { fireEvent.change(screen.getByLabelText('Text'), { target: { value: 'abc' } }) })
    expect(writes).toEqual([{ input: { text: 'abc' }, output: '' }])
    unmount()
    await act(async () => { pending.resolve({ output: 'x' }) })
    expect(writes).toHaveLength(1)
  })
})

describe('Preview', () => {
  it('Preview renders from output', () => {
    const seen = []
    function Preview({ input, output }) {
      seen.push({ input, output })
      return <p>{`preview of ${output}`}</p>
    }
    setAdapters({
      jwt: {
        slug: 'jwt',
        fields: [{ name: 'text', label: 'Text', kind: 'text' }],
        defaults: { text: '' },
        run: ({ text }) => ({ output: text.toUpperCase() }),
        Preview,
      },
    })
    mount(noteWith(serializeBlock('jwt', { input: { text: 'abc' }, output: 'ABC' })))
    expect(screen.getByText('preview of ABC')).toBeTruthy()
    expect(seen.at(-1)).toEqual({ input: { text: 'abc' }, output: 'ABC' })
    act(() => { fireEvent.change(screen.getByLabelText('Text'), { target: { value: 'q' } }) })
    expect(screen.getByText('preview of Q')).toBeTruthy()
  })
})

describe('adapter loading', () => {
  it('chunk load failure falls back', async () => {
    setAdapters(null)
    stubLoader('hash', () => Promise.reject(new Error('chunk failed')))
    const doc = noteWith('```tool:hash\n```')
    mount(doc)
    expect(await screen.findByText("This tool's saved form could not be loaded.")).toBeTruthy()
    expect(await screen.findByRole('button', { name: 'Generate Hash' })).toBeTruthy()
    expect(getEditorText(LABEL)).toBe(doc)
  })

  it('loading state', async () => {
    setAdapters(null)
    const pending = deferred()
    stubLoader('hash', () => pending.promise)
    const doc = noteWith(serializeBlock('hash', { input: { text: 'a' }, output: '' }))
    mount(doc)
    expect(screen.getByText('Loading…')).toBeTruthy()
    expect(screen.queryByText("This tool has no saved form, so its input is not saved in the note.")).toBeNull()
    expect(screen.queryByText("This tool's saved form could not be loaded.")).toBeNull()
    expect(screen.queryByRole('button', { name: 'Generate Hash' })).toBeNull()
    await act(async () => {
      pending.resolve({
        default: {
          slug: 'hash',
          fields: [{ name: 'text', label: 'Text', kind: 'text' }],
          defaults: { text: '' },
          run: () => ({ output: '' }),
        },
      })
    })
    expect(screen.queryByText('Loading…')).toBeNull()
    expect(screen.getByLabelText('Text').value).toBe('a')
    expect(getEditorText(LABEL)).toBe(doc)
  })

  it('a registered adapter loads on demand', async () => {
    setAdapters(null)
    mount(noteWith(serializeBlock('base64', { input: { text: 'hi', mode: 'encode' }, output: 'aGk=' })))
    expect(await screen.findByLabelText('Text')).toBeTruthy()
    expect(screen.getByText('aGk=')).toBeTruthy()
  })
})
