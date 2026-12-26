import { describe, expect, it } from 'vitest'
import { EditorState } from '@codemirror/state'
import { ensureSyntaxTree } from '@codemirror/language'
import { markdownLanguage } from '@codemirror/lang-markdown'
import { livePreviewRanges, needsRebuild } from './livePreview'

function ranges(doc, cursor = doc.length, head) {
  const state = EditorState.create({
    doc,
    selection: { anchor: cursor, head: head ?? cursor },
    extensions: [markdownLanguage],
  })
  ensureSyntaxTree(state, state.doc.length, 5000)
  return livePreviewRanges(state)
}
const text = (doc, r) => doc.slice(r.from, r.to)
const of = (list, kind) => list.filter((r) => r.kind === kind)

describe('livePreviewRanges', () => {
  it('hides heading marks off the cursor line', () => {
    const doc = '# Title\n\ntext'
    const off = ranges(doc)
    expect(of(off, 'hide').map((r) => text(doc, r))).toEqual(['# '])
    expect(of(off, 'h1').map((r) => text(doc, r))).toEqual(['# Title'])
    const on = ranges(doc, 3)
    expect(of(on, 'hide')).toEqual([])
    expect(of(on, 'h1')).toHaveLength(1)
  })

  it('styles h4 to h6 and underlined headings', () => {
    const list = ranges('#### Four\n\n##### Five\n\n###### Six\n\nTitle\n===\n\nSub\n---\n\nx')
    for (const kind of ['h1', 'h2', 'h4', 'h5', 'h6']) expect(of(list, kind)).toHaveLength(1)
    const doc = 'Two\nlines\n===\n\nx'
    expect(of(ranges(doc), 'h1').map((r) => text(doc, r))).toEqual(['Two', 'lines'])
  })

  it('leaves the properties at the top alone', () => {
    const doc = '---\ntype: finding\nseverity: high\n---\n\n# T\n\nx'
    const list = ranges(doc)
    expect(of(list, 'h2')).toEqual([])
    expect(of(list, 'h1').map((r) => text(doc, r))).toEqual(['# T'])
    expect(of(list, 'hide').map((r) => text(doc, r))).toEqual(['# '])
  })

  it('keeps the quote style on code inside a quote', () => {
    expect(of(ranges('> a\n> ```\n> code\n> ```\n> b\n\nx'), 'quote')).toHaveLength(5)
  })

  it('styles h2 and h3 lines', () => {
    const doc = '## Two\n### Three\n\nx'
    const list = ranges(doc)
    expect(of(list, 'h2')).toHaveLength(1)
    expect(of(list, 'h3')).toHaveLength(1)
  })

  it('strong and em', () => {
    const doc = 'a **b** _c_\n\nelsewhere'
    const list = ranges(doc)
    expect(of(list, 'hide').map((r) => text(doc, r))).toEqual(['**', '**', '_', '_'])
    expect(of(list, 'strong').map((r) => text(doc, r))).toEqual(['b'])
    expect(of(list, 'em').map((r) => text(doc, r))).toEqual(['c'])
  })

  it('inline code and links', () => {
    const doc = 'see `x` and [site](https://a.b)\n\nelsewhere'
    const list = ranges(doc)
    expect(of(list, 'hide').map((r) => text(doc, r))).toEqual(['`', '`', '[', '](https://a.b)'])
    expect(of(list, 'code').map((r) => text(doc, r))).toEqual(['x'])
    expect(of(list, 'link').map((r) => text(doc, r))).toEqual(['site'])
  })

  it('fenced code is untouched', () => {
    const doc = 'a\n\n```js\n# not **heading** `x`\n```\n\nb'
    const start = doc.indexOf('```')
    const end = doc.lastIndexOf('```') + 3
    const list = ranges(doc, 0)
    expect(list.filter((r) => r.from < end && r.to > start)).toEqual([])
  })

  it('selection spanning lines reveals all of them', () => {
    const doc = '# One\n**two**\n_three_\n\nfour'
    const list = ranges(doc, 0, doc.indexOf('three'))
    expect(of(list, 'hide')).toEqual([])
    expect(of(list, 'h1')).toHaveLength(1)
  })

  it('hides quote marks and styles quote lines', () => {
    const doc = '> quoted\n\nx'
    const list = ranges(doc)
    expect(of(list, 'hide').map((r) => text(doc, r))).toEqual(['> '])
    expect(of(list, 'quote')).toHaveLength(1)
  })

  it('is sorted by from', () => {
    const list = ranges('# T\n\n**a** `b` [c](d)\n\nz')
    expect(list.map((r) => r.from)).toEqual([...list.map((r) => r.from)].sort((a, b) => a - b))
  })
})

describe('needsRebuild', () => {
  it('rebuilds when only the parse advanced', () => {
    const doc = Array.from({ length: 20000 }, (_, i) => `# Heading ${i}`).join('\n')
    const before = EditorState.create({ doc, extensions: [markdownLanguage] })
    ensureSyntaxTree(before, doc.length, 5000)
    const after = before.update({}).state
    const update = { startState: before, state: after, docChanged: false, selectionSet: false, viewportChanged: false }
    expect(needsRebuild(update)).toBe(true)
  })

  it('does not rebuild when nothing relevant changed', () => {
    const state = EditorState.create({ doc: 'x', extensions: [markdownLanguage] })
    const update = { startState: state, state, docChanged: false, selectionSet: false, viewportChanged: false }
    expect(needsRebuild(update)).toBe(false)
  })
})
