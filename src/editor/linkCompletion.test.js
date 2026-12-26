import { describe, expect, it } from 'vitest'
import { EditorState } from '@codemirror/state'
import { CompletionContext } from '@codemirror/autocomplete'
import { linkCompletionSource } from './linkCompletion.js'

const notes = [
  { id: '1', path: 'Recon.md', name: 'Recon.md', folder: '' },
  { id: '2', path: 'a/Login.md', name: 'Login.md', folder: 'a' },
  { id: '3', path: 'b/c/Login.md', name: 'Login.md', folder: 'b/c' },
]

function run(doc, getNotes = () => notes) {
  const pos = doc.indexOf('|') === -1 ? doc.length : doc.indexOf('|')
  const text = doc.replace('|', '')
  const state = EditorState.create({ doc: text })
  return linkCompletionSource(getNotes)(new CompletionContext(state, pos, false))
}

describe('linkCompletionSource', () => {
  it('offers names after [[', () => {
    const result = run('see [[Re')
    expect(result.from).toBe(6)
    expect(result.options.map((o) => o.label)).toContain('Recon')
  })
  it('is inactive without [[', () => {
    expect(run('see Re')).toBeNull()
  })
  it('is inactive after a closed link', () => {
    expect(run('[[a]] b')).toBeNull()
  })
  it('uses folder forms for shared names', () => {
    const labels = run('[[').options.map((o) => o.label)
    expect(labels).toContain('a/Login')
    expect(labels).toContain('b/c/Login')
    expect(run('[[').options.find((o) => o.label === 'a/Login').detail).toBe('a')
  })
  it('skips names whose link would not parse back', () => {
    const odd = [...notes, { id: '4', path: 'C# notes.md' }, { id: '5', path: 'x/a]b.md' }]
    const labels = run('[[', () => odd).options.map((o) => o.label)
    expect(labels).toEqual(['Recon', 'a/Login', 'b/c/Login'])
  })
  it('apply adds ]] unless already present', () => {
    const opt = run('[[Re').options[0]
    const a = EditorState.create({ doc: '[[Re' })
    const calls = []
    opt.apply({ state: a, dispatch: (s) => calls.push(s) }, opt, 2, 4)
    expect(calls[0].changes).toEqual({ from: 2, to: 4, insert: opt.label + ']]' })
    expect(calls[0].selection.anchor).toBe(2 + opt.label.length + 2)
    const b = EditorState.create({ doc: '[[Re]]' })
    opt.apply({ state: b, dispatch: (s) => calls.push(s) }, opt, 2, 4)
    expect(calls[1].changes.insert).toBe(opt.label)
    expect(calls[1].selection.anchor).toBe(2 + opt.label.length + 2)
  })
  it('apply replaces the rest of the name in a closed link', () => {
    const applied = (doc) => {
      const pos = doc.indexOf('^')
      let state = EditorState.create({ doc: doc.replace('^', '') })
      const from = doc.lastIndexOf('[[', pos) + 2
      const opt = run('[[Re').options[0]
      opt.apply({ state, dispatch: (spec) => { state = state.update(spec).state } }, opt, from, pos)
      const at = state.selection.main.head
      return `${state.sliceDoc(0, at)}^${state.sliceDoc(at)}`
    }
    expect(applied('see [[Re^con]] x')).toBe('see [[Recon]]^ x')
    expect(applied('[[Re^c|alias]]')).toBe('[[Recon^|alias]]')
    expect(applied('[[Re^c#Top]]')).toBe('[[Recon^#Top]]')
    expect(applied('[[Re^ and [[Loot]]')).toBe('[[Recon]]^ and [[Loot]]')
    expect(applied('[[Re^ and more')).toBe('[[Recon]]^ and more')
  })
})
