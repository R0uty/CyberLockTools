import { describe, expect, it } from 'vitest'
import { EditorState } from '@codemirror/state'
import { markdownLanguage } from '@codemirror/lang-markdown'
import { findToolBlocks } from './findToolBlocks'
import { parseBlockBody, serializeBlock } from './blockFormat'

const stateOf = (doc) => EditorState.create({ doc, extensions: [markdownLanguage] })

describe('findToolBlocks', () => {
  it('finds two blocks', () => {
    const a = '```tool:jwt\ninput:\n  token: a.b.c\noutput: ""\n```'
    const b = '```tool:base64\ninput: {}\n```'
    const doc = `# Note\n\n${a}\n\ntext\n\n${b}\n`
    const blocks = findToolBlocks(stateOf(doc))
    expect(blocks.map((x) => x.slug)).toEqual(['jwt', 'base64'])
    expect(doc.slice(blocks[0].from, blocks[0].to)).toBe(a)
    expect(doc.slice(blocks[1].from, blocks[1].to)).toBe(b)
    expect(blocks[1].body).toBe('input: {}')
  })

  it('ignores other fences', () => {
    const doc = '```js\nconst a = 1\n```\n\n```\nplain\n```\n'
    expect(findToolBlocks(stateOf(doc))).toEqual([])
  })

  it('handles a four-backtick fence that contains a triple-backtick line', () => {
    const block = '````tool:xss\ninput: {}\noutput: |-\n  ```\n  <script>\n````'
    const doc = `before\n\n${block}\n\nafter`
    const [found, ...rest] = findToolBlocks(stateOf(doc))
    expect(rest).toEqual([])
    expect(found.slug).toBe('xss')
    expect(doc.slice(found.from, found.to)).toBe(block)
    expect(parseBlockBody(found.body)).toEqual({ ok: true, input: {}, output: '```\n<script>' })
  })

  it('excludes an unclosed fence', () => {
    const doc = 'text\n\n```tool:jwt\ninput: {}\noutput: x\n'
    expect(findToolBlocks(stateOf(doc))).toEqual([])
    expect(findToolBlocks(stateOf('```tool:jwt'))).toEqual([])
  })

  it('body range is exactly the YAML text', () => {
    const yaml = 'input:\n  token: a.b.c\noutput: |-\n  line1\n  line2'
    const doc = `intro\n\n\`\`\`tool:jwt\n${yaml}\n\`\`\`\n\nend`
    const [block] = findToolBlocks(stateOf(doc))
    expect(block.body).toBe(yaml)
    expect(doc.slice(block.bodyFrom, block.bodyTo)).toBe(yaml)
  })

  it('empty body is an empty range', () => {
    const doc = 'x\n\n```tool:hash\n```\n'
    const [block] = findToolBlocks(stateOf(doc))
    expect(block.slug).toBe('hash')
    expect(block.body).toBe('')
    expect(block.bodyFrom).toBe(block.bodyTo)
    expect(block.bodyFrom).toBeGreaterThan(block.from)
    expect(block.bodyTo).toBeLessThan(block.to)
  })

  it('output ending in blank lines round trips through the body', () => {
    for (const output of ['x\n\n', 'x\n\n\n', '\n']) {
      const data = { input: { token: 't' }, output }
      const doc = `a\n\n${serializeBlock('jwt', data)}\n\nb`
      const [block] = findToolBlocks(stateOf(doc))
      expect(parseBlockBody(block.body)).toEqual({ ok: true, ...data })
    }
  })

  it('keeps unknown slugs (syntactic only)', () => {
    const doc = 'a\n\n```tool:nope\n```\n'
    expect(findToolBlocks(stateOf(doc)).map((b) => b.slug)).toEqual(['nope'])
  })

  it('ignores fences nested in lists and quotes', () => {
    const doc = '- item\n\n  ```tool:jwt\n  input: {}\n  ```\n\n> ```tool:jwt\n> input: {}\n> ```\n'
    expect(findToolBlocks(stateOf(doc))).toEqual([])
  })
})
