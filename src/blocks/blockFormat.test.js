import { describe, expect, it } from 'vitest'
import { fenceFor, parseBlockBody, parseInfo, serializeBlock } from './blockFormat'

const bodyOf = (block) => block.split('\n').slice(1, -1).join('\n')

describe('blockFormat', () => {
  it('fence grows past the longest backtick run', () => {
    expect(fenceFor('a')).toBe('```')
    expect(fenceFor('x ```` y')).toBe('`````')
    const block = serializeBlock('xss', { input: {}, output: '```<script>' })
    expect(block.startsWith('````tool:xss\n')).toBe(true)
    expect(block.endsWith('\n````')).toBe(true)
  })

  it('round trips input and output', () => {
    const outputs = ['line1\nline2\n', 'a: b # c', ' leading space', '---', 'x\n\n', 'x\n\n\n', '\n', '```<script>', '']
    for (const output of outputs) {
      const data = { input: { token: 'a.b.c', mode: 'decode' }, output }
      const parsed = parseBlockBody(bodyOf(serializeBlock('jwt', data)))
      expect(parsed).toEqual({ ok: true, ...data })
    }
  })

  it('empty body reads as defaults', () => {
    expect(parseBlockBody('')).toEqual({ ok: true, input: {}, output: '' })
    expect(parseBlockBody('   \n')).toEqual({ ok: true, input: {}, output: '' })
  })

  it('keeps raw text', () => {
    const bad = parseBlockBody('input: [unclosed')
    expect(bad.ok).toBe(false)
    expect(bad.error.startsWith('Block text is not valid YAML')).toBe(true)
    expect(parseBlockBody('- a\n- b')).toEqual({ ok: false, error: 'Block text must be a mapping' })
  })

  it('does not evaluate tags', () => {
    expect(parseBlockBody('input: !!js/function "function(){}"').ok).toBe(false)
  })

  it('wrong field types', () => {
    expect(parseBlockBody('input: 3')).toEqual({ ok: false, error: 'input must be a mapping' })
    expect(parseBlockBody('output: [1]')).toEqual({ ok: false, error: 'output must be text' })
    expect(parseBlockBody('input: {a: 1}')).toEqual({ ok: true, input: { a: 1 }, output: '' })
  })

  it('parseInfo', () => {
    expect(parseInfo('tool:jwt')).toBe('jwt')
    expect(parseInfo('tool:jwt  ')).toBe('jwt')
    expect(parseInfo('tool:not-a-known-one')).toBe('not-a-known-one')
    expect(parseInfo('js')).toBeNull()
    expect(parseInfo('tool:')).toBeNull()
  })
})
