import { describe, expect, it } from 'vitest'
import { ADAPTER_LOADERS, loadAdapter } from './adapters.js'
import { TOOL_SLUGS } from './toolSlugs.js'
import { parseBlockBody, serializeBlock } from './blockFormat.js'

// Every registered adapter keeps the same contract with the card and the note.
describe('adapter contract', () => {
  it.each(Object.keys(ADAPTER_LOADERS))('%s', async (slug) => {
    const adapter = await loadAdapter(slug)
    expect(adapter.slug).toBe(slug)
    expect(Object.values(TOOL_SLUGS)).toContain(slug)
    for (const f of adapter.fields) {
      expect(['text', 'textarea', 'select', 'checkbox', 'number']).toContain(f.kind)
      // Only a text field renders as a password input with the "Not saved in the note" hint.
      if (f.secret) expect(f.kind).toBe('text')
      if (f.secret) expect(adapter.defaults[f.name]).toBe('')
      else expect(Object.hasOwn(adapter.defaults, f.name)).toBe(true)
      if (f.kind === 'select') expect(f.options).toContain(adapter.defaults[f.name])
      if (f.kind === 'checkbox') expect(typeof adapter.defaults[f.name]).toBe('boolean')
      if (f.kind === 'number') expect(typeof adapter.defaults[f.name]).toBe('number')
    }
    const result = await adapter.run({ ...adapter.defaults })
    expect(typeof (result.output ?? result.error)).toBe('string')
    // the defaults survive a block round trip unchanged
    const body = serializeBlock(slug, { input: adapter.defaults, output: '' })
    expect(parseBlockBody(body.split('\n').slice(1, -1).join('\n')).input).toEqual(adapter.defaults)
  })

  it('has an adapter for every tool', () => {
    expect(Object.keys(ADAPTER_LOADERS).sort()).toEqual(Object.values(TOOL_SLUGS).sort())
  })
})
