import { afterEach, describe, expect, it } from 'vitest'
import { blockTextFor, buildCommands, rankCommands, LIBRARY, VIEW_LABELS } from './palette.js'
import { TOOL_SLUGS } from '../blocks/toolSlugs.js'
import { loadAdapter, setAdapters } from '../blocks/adapters.js'
import { flowList } from '../flows/flowTemplates.js'
import { parseBlockBody, serializeBlock } from '../blocks/blockFormat.js'

const notes = [
  { id: 'n1', path: 'Findings/F-03.md' },
  { id: 'n2', path: 'Welcome.md' },
]

const toolCount = Object.keys(TOOL_SLUGS).length
const viewCount = Object.keys(VIEW_LABELS).length
const command = (label) => ({ id: label, label, group: 'Tools', run: { type: 'tool', title: label } })

describe('buildCommands', () => {
  it('lists a Flows command per flow only when a vault is open', () => {
    const withVault = buildCommands({ notes, canInsert: false, hasVault: true }).filter((c) => c.group === 'Flows')
    expect(withVault).toHaveLength(26)
    expect(withVault.map((c) => c.label)).toContain('New note from flow: Decode Flow')
    expect(withVault.find((c) => c.id === 'flow:decode').run).toEqual({ type: 'flowNote', key: 'decode' })
    expect(withVault.map((c) => c.label)).toEqual(flowList().map((f) => `New note from flow: ${f.label}`))
    expect(buildCommands({ notes, canInsert: false, hasVault: false }).filter((c) => c.group === 'Flows')).toHaveLength(0)
    expect(buildCommands({ notes, canInsert: false }).filter((c) => c.group === 'Flows')).toHaveLength(0)
  })

  it('lists the Engagement group in order only when a vault is open', () => {
    const labels = (opts) => buildCommands({ notes, canInsert: false, ...opts }).filter((c) => c.group === 'Engagement').map((c) => c.label)
    expect(labels({ hasVault: true })).toEqual(['New engagement', 'New finding', 'Open report'])
    expect(labels({ hasVault: false })).toEqual([])
    expect(labels({})).toEqual([])
  })

  it('lists Search notes only when a vault is open', () => {
    const found = (opts) => buildCommands({ notes, canInsert: false, ...opts }).filter((c) => c.group === 'Search')
    expect(found({ hasVault: true })).toEqual([{ id: 'action:search', label: 'Search notes', group: 'Search', run: { type: 'search' } }])
    expect(found({ hasVault: false })).toEqual([])
    expect(found({})).toEqual([])
  })

  it('lists Back up vault only with a vault and Restore backup always', () => {
    const found = (id, opts) => buildCommands({ notes, canInsert: false, ...opts }).filter((c) => c.id === id)
    expect(found('action:backup', { hasVault: true })).toEqual([{ id: 'action:backup', label: 'Back up vault', group: 'Vault', run: { type: 'backup' } }])
    expect(found('action:backup', { hasVault: false })).toEqual([])
    expect(found('action:export', { hasVault: true })).toEqual([{ id: 'action:export', label: 'Export as Markdown', group: 'Vault', run: { type: 'export' } }])
    expect(found('action:export', { hasVault: false })).toEqual([])
    const restore = [{ id: 'action:restore', label: 'Restore backup', group: 'Vault', run: { type: 'restore' } }]
    expect(found('action:restore', { hasVault: true })).toEqual(restore)
    expect(found('action:restore', { hasVault: false })).toEqual(restore)
  })

  it('lists Lock now only when the notes are encrypted', () => {
    const found = (opts) => buildCommands({ notes, canInsert: false, ...opts }).filter((c) => c.id === 'action:lock-now')
    const lockNow = [{ id: 'action:lock-now', label: 'Lock now', group: 'Vault', run: { type: 'lockNow' } }]
    expect(found({ encrypted: true })).toEqual(lockNow)
    expect(found({ encrypted: true, hasVault: true })).toEqual(lockNow)
    expect(found({ encrypted: false, hasVault: true })).toEqual([])
    expect(found({ hasVault: true })).toEqual([])
  })

  it('lists the lock settings only when the store can lock', () => {
    const found = (opts) => buildCommands({ notes, canInsert: false, ...opts }).filter((c) => c.id === 'action:lock')
    expect(found({ canLock: true })).toEqual([{ id: 'action:lock', label: 'Lock notes with a passphrase', group: 'Vault', run: { type: 'lock' } }])
    expect(found({ canLock: true, encrypted: true })).toEqual([{ id: 'action:lock', label: 'Lock settings', group: 'Vault', run: { type: 'lock' } }])
    expect(found({ hasVault: true })).toEqual([])
    expect(found({ canLock: false, encrypted: true })).toEqual([])
  })

  it('lists Open findings only when a vault is open', () => {
    const found = (hasVault) => buildCommands({ notes, canInsert: false, hasVault }).filter((c) => c.id === 'action:findings')
    expect(found(true).map((c) => c.run)).toEqual([{ type: 'findings' }])
    expect(found(false)).toEqual([])
  })

  it('lists Open graph only when a vault is open', () => {
    const found = (opts) => buildCommands({ notes, canInsert: false, ...opts }).filter((c) => c.id === 'action:graph')
    expect(found({ hasVault: true })).toEqual([{ id: 'action:graph', label: 'Open graph', group: 'Navigate', run: { type: 'graph' } }])
    expect(found({ hasVault: false })).toEqual([])
    expect(found({})).toEqual([])
  })

  it('builds one entry per note, tool and view', () => {
    const commands = buildCommands({ notes, canInsert: false, hasVault: true })
    const inGroup = (group) => commands.filter((c) => c.group === group)
    expect(inGroup('Notes').map((c) => c.label)).toEqual(['F-03', 'Welcome'])
    expect(inGroup('Notes')[0].run).toEqual({ type: 'note', noteId: 'n1' })
    expect(inGroup('Tools')).toHaveLength(toolCount)
    expect(inGroup('Tools').find((c) => c.label === 'JWT Debugger').run).toEqual({ type: 'tool', title: 'JWT Debugger' })
    expect(inGroup('Views')).toHaveLength(viewCount)
    expect(inGroup('Views').find((c) => c.label === 'Skills').run).toEqual({ type: 'view', view: 'skills' })
    expect(inGroup('Views').find((c) => c.label === 'Flow Map')).toBeUndefined()
    expect(LIBRARY).not.toContain('flow-map')
    expect(inGroup('Actions').map((c) => c.label)).toEqual(['New note'])
    expect(inGroup('Settings').map((c) => [c.id, c.label])).toEqual([
      ['theme:light', 'Theme: Light'],
      ['theme:system', 'Theme: System'],
      ['theme:dark', 'Theme: Lamplight'],
    ])
    expect(inGroup('Settings')[2].run).toEqual({ type: 'theme', theme: 'dark' })
    expect(new Set(commands.map((c) => c.id)).size).toBe(commands.length)
  })

  it('lists New note only when a vault is open', () => {
    const found = (hasVault) => buildCommands({ notes: [], canInsert: false, hasVault }).some((c) => c.id === 'action:new-note')
    expect(found(true)).toBe(true)
    expect(found(false)).toBe(false)
  })

  it('Insert block entries only when a note is open', () => {
    expect(buildCommands({ notes, canInsert: false }).some((c) => c.group === 'Insert block')).toBe(false)
    const inserts = buildCommands({ notes, canInsert: true }).filter((c) => c.group === 'Insert block')
    expect(inserts).toHaveLength(40)
    expect(inserts.map((c) => c.label)).toEqual(Object.keys(TOOL_SLUGS).map((title) => `Insert ${title} block`))
    expect(inserts.find((c) => c.label === 'Insert JWT Debugger block').run).toEqual({ type: 'insert', slug: 'jwt' })
  })
})

describe('rankCommands', () => {
  it('ranks prefix over word-start match', () => {
    const labels = rankCommands(buildCommands({ notes, canInsert: true }), 'jw').map((c) => c.label)
    expect(labels).toContain('Insert JWT Debugger block')
    expect(labels.indexOf('JWT Debugger')).toBeLessThan(labels.indexOf('Insert JWT Debugger block'))
  })

  it('prefers shorter labels, then a word start over a scattered match', () => {
    const commands = ['xa_b_c', 'abc long', 'abc', 'the abc'].map(command)
    expect(rankCommands(commands, 'ABC').map((c) => c.label)).toEqual(['abc', 'abc long', 'the abc', 'xa_b_c'])
  })

  it('an empty query shows some of every group, with New note right after the notes', () => {
    const many = Array.from({ length: 60 }, (_, i) => ({ id: `m${i}`, path: `Note ${i}.md` }))
    const commands = buildCommands({ notes: many, canInsert: true, hasVault: true, encrypted: true, canLock: true })
    const shown = rankCommands(commands, '')
    expect(shown[6].label).toBe('New note')
    expect(new Set(shown.map((c) => c.group))).toEqual(new Set(commands.map((c) => c.group)))
    expect(shown.filter((c) => c.group === 'Notes').map((c) => c.label)).toEqual(['Note 0', 'Note 1', 'Note 2', 'Note 3', 'Note 4', 'Note 5'])
    expect(shown.length).toBeLessThanOrEqual(50)
    // Only the long groups are shortened.
    for (const group of ['Views', 'Vault', 'Settings', 'Engagement']) {
      expect(shown.filter((c) => c.group === group)).toEqual(commands.filter((c) => c.group === group))
    }
    expect(rankCommands(commands, '   ')).toEqual(shown)
  })

  it('returns at most 50 results', () => {
    const commands = Array.from({ length: 80 }, (_, i) => command(`item ${i}`))
    expect(rankCommands(commands, 'item')).toHaveLength(50)
  })

  it('no match returns an empty list', () => {
    expect(rankCommands(buildCommands({ notes, canInsert: true }), 'zzqqx')).toEqual([])
  })
})

describe('blockTextFor', () => {
  afterEach(() => setAdapters(null))

  it('serializes the adapter defaults for a saved block', async () => {
    const { defaults, run } = await loadAdapter('jwt')
    const output = (await run({ ...defaults })).output ?? ''
    const text = await blockTextFor('jwt')
    expect(text).toBe(serializeBlock('jwt', { input: defaults, output }))
    expect(text.startsWith('```tool:jwt\n')).toBe(true)
    expect(parseBlockBody(text.split('\n').slice(1, -1).join('\n'))).toEqual({ ok: true, input: defaults, output })
  })

  it('writes the output of a run on the defaults', async () => {
    const { defaults, run } = await loadAdapter('xss')
    const { output } = await run({ ...defaults })
    expect(output).toBeTruthy()
    const text = await blockTextFor('xss')
    expect(text).toBe(serializeBlock('xss', { input: defaults, output }))
  })

  it('writes the output of an async run', async () => {
    setAdapters({ jwt: { slug: 'jwt', fields: [], defaults: {}, run: () => Promise.resolve({ output: 'later' }) } })
    expect(await blockTextFor('jwt')).toBe(serializeBlock('jwt', { input: {}, output: 'later' }))
  })

  it('writes an empty output when the run throws, rejects, errors or gives no text', async () => {
    const runs = [
      () => { throw new Error('boom') },
      () => Promise.reject(new Error('boom')),
      () => ({ error: 'bad input' }),
      () => ({ output: 42 }),
      () => undefined,
    ]
    for (const run of runs) {
      setAdapters({ jwt: { slug: 'jwt', fields: [{ name: 'token', label: 'Token', kind: 'text' }], defaults: { token: 'abc' }, run } })
      expect(await blockTextFor('jwt')).toBe(serializeBlock('jwt', { input: { token: 'abc' }, output: '' }))
    }
  })

  it('leaves secret fields out of the inserted block', async () => {
    setAdapters({
      jwt: {
        slug: 'jwt',
        fields: [
          { name: 'token', label: 'Token', kind: 'text' },
          { name: 'key', label: 'Key', kind: 'text', secret: true },
        ],
        defaults: { token: 'abc', key: '' },
        run: () => ({ output: '' }),
      },
    })
    const text = await blockTextFor('jwt')
    expect(text).toBe(serializeBlock('jwt', { input: { token: 'abc' }, output: '' }))
    expect(text).not.toContain('key')
  })

  it('inserts an empty fence when the adapter cannot be loaded', async () => {
    setAdapters(null)
    const { ADAPTER_LOADERS } = await import('../blocks/adapters.js')
    const real = ADAPTER_LOADERS.jwt
    ADAPTER_LOADERS.jwt = () => Promise.reject(new Error('chunk failed'))
    try {
      expect(await blockTextFor('jwt')).toBe('```tool:jwt\n```')
    } finally {
      ADAPTER_LOADERS.jwt = real
    }
  })

  it('inserts an empty fence for a tool without an adapter', async () => {
    expect(await blockTextFor('no-adapter-tool')).toBe('```tool:no-adapter-tool\n```')
  })
})
