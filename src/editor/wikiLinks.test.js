/* @vitest-environment jsdom */
import { describe, expect, it } from 'vitest'
import { EditorState } from '@codemirror/state'
import { ensureSyntaxTree } from '@codemirror/language'
import { markdownLanguage } from '@codemirror/lang-markdown'
import { EditorView } from '@codemirror/view'
import { livePreview } from './livePreview'
import { wikiLinkRanges, wikiLinks } from './wikiLinks'

function ranges(doc, cursor = doc.length) {
  const state = EditorState.create({ doc, selection: { anchor: cursor }, extensions: [markdownLanguage] })
  ensureSyntaxTree(state, state.doc.length, 5000)
  return wikiLinkRanges(state)
}
const text = (doc, r) => doc.slice(r.from, r.to)
const of = (list, kind) => list.filter((r) => r.kind === kind)

describe('wikiLinkRanges', () => {
  it('hides brackets and marks the text on inactive lines', () => {
    const doc = 'see [[Recon]]\n\nelsewhere'
    const list = ranges(doc)
    expect(of(list, 'hide').map((r) => text(doc, r))).toEqual(['[[', ']]'])
    expect(of(list, 'wikilink').map((r) => text(doc, r))).toEqual(['Recon'])
    expect(of(list, 'wikilink')[0].target).toBe('Recon')
  })

  it('shows brackets on the cursor line but keeps the link', () => {
    const doc = 'see [[Recon]]\n\nelsewhere'
    const list = ranges(doc, 6)
    expect(of(list, 'hide')).toEqual([])
    expect(of(list, 'wikilink')).toHaveLength(1)
  })

  it('hides all but the alias', () => {
    const doc = '[[Recon#Top|r]]\n\nx'
    const list = ranges(doc, doc.length)
    expect(of(list, 'hide').map((r) => text(doc, r))).toEqual(['[[Recon#Top|', ']]'])
    expect(of(list, 'wikilink').map((r) => text(doc, r))).toEqual(['r'])
    expect(of(list, 'wikilink')[0].target).toBe('Recon')
  })

  it('keeps the heading visible without an alias', () => {
    const doc = '[[Recon#Top]]\n\nx'
    const list = ranges(doc)
    expect(of(list, 'wikilink').map((r) => text(doc, r))).toEqual(['Recon#Top'])
  })

  it('ignores code and embeds', () => {
    const doc = '```\n[[A]]\n```\n\n`[[B]]`\n\n![[C]]\n\n    [[D]]\n\nend'
    expect(ranges(doc)).toEqual([])
  })

  it('ignores frontmatter and blank targets', () => {
    const doc = '---\nrel: [[x]]\n---\n[[ok]]\n\n[[ ]]\n\nend'
    const list = ranges(doc, doc.length)
    expect(of(list, 'wikilink').map((r) => text(doc, r))).toEqual(['ok'])
  })

  it('treats --- without a closing fence as text', () => {
    const doc = '---\n[[x]]\n\nend'
    expect(of(ranges(doc), 'wikilink')).toHaveLength(1)
  })

  it('coexists with livePreview on nested marks', () => {
    for (const doc of ['**[[a]]**\n\nx', '[[a]](http://x)\n\nx']) {
      const state = EditorState.create({ doc, extensions: [markdownLanguage, livePreview, wikiLinks(() => {})] })
      const view = new EditorView({ state, parent: document.body })
      expect(() => view.destroy()).not.toThrow()
    }
  })
})
