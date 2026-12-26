import { describe, expect, it } from 'vitest'
import { initialWorkspace, loadWorkspace, tabKey, workspaceReducer } from './workspace.js'

const n = id => ({ kind: 'note', noteId: id })
const open = (s, tab) => workspaceReducer(s, { type: 'open', tab })

describe('workspace', () => {
  it('opens, focuses existing and inserts after active', () => {
    let s = open(open(initialWorkspace, n('a')), n('b'))
    s = workspaceReducer(s, { type: 'activate', key: 'note:a' })
    s = open(s, n('c'))
    expect(s.tabs.map(tabKey)).toEqual(['note:a', 'note:c', 'note:b'])
    expect(open(s, n('b')).tabs).toHaveLength(3)
    expect(open(s, n('b')).activeKey).toBe('note:b')
  })
  it('close activates right neighbour, then left, then null', () => {
    let s = [n('a'), n('b'), n('c')].reduce(open, initialWorkspace)
    s = workspaceReducer(workspaceReducer(s, { type: 'activate', key: 'note:b' }), { type: 'close', key: 'note:b' })
    expect(s.activeKey).toBe('note:c')
    s = workspaceReducer(s, { type: 'close', key: 'note:c' })
    expect(s.activeKey).toBe('note:a')
    expect(workspaceReducer(s, { type: 'close', key: 'note:a' }).activeKey).toBeNull()
  })
  it('setVault drops note tabs only', () => {
    const s = [n('a'), { kind: 'tool', title: 'Base64' }].reduce(open, initialWorkspace)
    expect(workspaceReducer(s, { type: 'setVault', vaultId: 'v2' }).tabs.map(tabKey)).toEqual(['tool:Base64'])
  })
  it('pruneNotes removes tabs for deleted notes', () => {
    const s = [n('a'), n('gone')].reduce(open, initialWorkspace)
    const p = workspaceReducer(s, { type: 'pruneNotes', existingIds: ['a'] })
    expect(p.tabs.map(tabKey)).toEqual(['note:a'])
    expect(p.activeKey).toBe('note:a')
  })
  it('loadWorkspace survives garbage', () => {
    expect(loadWorkspace(() => '{nope')).toEqual(initialWorkspace)
    expect(loadWorkspace(() => JSON.stringify({ vaultId: 'v', tabs: [{ kind: 'evil' }, n('a')], activeKey: 'note:a' })).tabs).toEqual([n('a')])
  })
})

describe('workspace edge cases', () => {
  const load = value => loadWorkspace(() => JSON.stringify(value))

  it('reopening a view tab replaces its category and focuses it', () => {
    let s = open(initialWorkspace, { kind: 'view', view: 'tools', category: 'web' })
    s = open(s, n('a'))
    s = open(s, { kind: 'view', view: 'tools', category: 'crypto' })
    expect(s.tabs).toHaveLength(2)
    expect(s.tabs[0]).toEqual({ kind: 'view', view: 'tools', category: 'crypto' })
    expect(s.activeKey).toBe('view:tools')
  })
  it('loadWorkspace drops tabs with the wrong shape', () => {
    const tabs = [
      { kind: 'note' },
      { kind: 'note', noteId: 5 },
      { kind: 'view', view: 'nope' },
      { kind: 'view' },
      { kind: 'tool' },
      { kind: 'tool', title: 7 },
      null,
      { kind: 'view', view: 'about' },
      { kind: 'tool', title: 'Base64' },
    ]
    expect(load({ vaultId: null, tabs, activeKey: null }).tabs.map(tabKey)).toEqual(['view:about', 'tool:Base64'])
  })
  it('loadWorkspace drops a saved tab for the retired Lab Notes screen', () => {
    const state = load({ vaultId: 'v', tabs: [{ kind: 'view', view: 'lab-notes' }, n('a')], activeKey: 'view:lab-notes' })
    expect(state.tabs.map(tabKey)).toEqual(['note:a'])
    expect(state.activeKey).toBe('note:a')
  })
  it('loadWorkspace drops a saved tab for the retired Flow Map screen', () => {
    const state = load({ vaultId: 'v', tabs: [{ kind: 'view', view: 'flow-map' }, n('a')], activeKey: 'view:flow-map' })
    expect(state.tabs.map(tabKey)).toEqual(['note:a'])
    expect(state.activeKey).toBe('note:a')
  })
  it('loadWorkspace falls back when activeKey dangles', () => {
    expect(load({ vaultId: 'v', tabs: [n('a'), n('b')], activeKey: 'note:zzz' }).activeKey).toBe('note:a')
    expect(load({ vaultId: 'v', tabs: [], activeKey: 'note:zzz' }).activeKey).toBeNull()
  })
  it('loadWorkspace drops duplicate tabs', () => {
    expect(load({ vaultId: 'v', tabs: [n('a'), n('a'), n('b')], activeKey: 'note:b' }).tabs.map(tabKey)).toEqual(['note:a', 'note:b'])
  })
  it('pruneNotes falls back to the first tab, or null, when the active tab is pruned', () => {
    const s = [{ kind: 'tool', title: 'T' }, n('a'), n('gone')].reduce(open, initialWorkspace)
    expect(workspaceReducer(s, { type: 'pruneNotes', existingIds: ['a'] }).activeKey).toBe('tool:T')
    const only = open(initialWorkspace, n('gone'))
    expect(workspaceReducer(only, { type: 'pruneNotes', existingIds: [] }).activeKey).toBeNull()
  })
  it('setVault falls back when the active note tab is dropped', () => {
    const s = [{ kind: 'view', view: 'about' }, n('a')].reduce(open, initialWorkspace)
    const next = workspaceReducer(s, { type: 'setVault', vaultId: 'v2' })
    expect(next.vaultId).toBe('v2')
    expect(next.activeKey).toBe('view:about')
    expect(workspaceReducer(open(initialWorkspace, n('a')), { type: 'setVault', vaultId: 'v3' }).activeKey).toBeNull()
  })
  it('closing a background tab keeps the active tab', () => {
    const s = [n('a'), n('b'), n('c')].reduce(open, initialWorkspace)
    const next = workspaceReducer(s, { type: 'close', key: 'note:a' })
    expect(next.tabs.map(tabKey)).toEqual(['note:b', 'note:c'])
    expect(next.activeKey).toBe('note:c')
  })
  it('activate on an unknown key is a no-op', () => {
    const s = open(initialWorkspace, n('a'))
    expect(workspaceReducer(s, { type: 'activate', key: 'note:zzz' })).toBe(s)
  })
  it('unknown action returns the same state object', () => {
    const s = open(initialWorkspace, n('a'))
    expect(workspaceReducer(s, { type: 'bogus' })).toBe(s)
  })
  it('report tabs open, dedupe, and drop with the vault', () => {
    const r = { kind: 'report', engagementId: 'e1' }
    let s = open(open(initialWorkspace, r), n('a'))
    expect(s.tabs.map(tabKey)).toEqual(['report:e1', 'note:a'])
    expect(open(s, { ...r }).tabs).toHaveLength(2)
    expect(open(s, r).activeKey).toBe('report:e1')
    s = workspaceReducer(s, { type: 'setVault', vaultId: 'v2' })
    expect(s.tabs).toEqual([])
  })
  it('pruneNotes drops report tabs whose engagement is gone', () => {
    const s = [{ kind: 'report', engagementId: 'e1' }, { kind: 'report', engagementId: 'e2' }].reduce(open, initialWorkspace)
    const next = workspaceReducer(s, { type: 'pruneNotes', existingIds: ['e2'] })
    expect(next.tabs.map(tabKey)).toEqual(['report:e2'])
    expect(next.activeKey).toBe('report:e2')
  })
  it('loadWorkspace keeps report tabs with a string engagementId only', () => {
    const tabs = [{ kind: 'report' }, { kind: 'report', engagementId: 4 }, { kind: 'report', engagementId: 'e1' }]
    expect(load({ vaultId: null, tabs, activeKey: null }).tabs.map(tabKey)).toEqual(['report:e1'])
  })
  it('keeps one findings tab, through a reload and a vault switch', () => {
    const tab = { kind: 'findings' }
    let s = workspaceReducer(initialWorkspace, { type: 'open', tab })
    s = workspaceReducer(s, { type: 'open', tab })
    s = workspaceReducer(s, { type: 'setVault', vaultId: 'v2' })
    s = workspaceReducer(s, { type: 'pruneNotes', existingIds: [] })
    expect(loadWorkspace(() => JSON.stringify(s))).toEqual({ vaultId: 'v2', tabs: [tab], activeKey: 'findings' })
  })

  describe('graph tab', () => {
    const g = focusId => ({ kind: 'graph', focusId })
    const saved = tabs => ({ vaultId: 'v', tabs, activeKey: null })
    const load = state => loadWorkspace(() => JSON.stringify(state))
    it('has a single key and validates focusId', () => {
      expect(tabKey(g('a'))).toBe('graph')
      expect(load(saved([g('a')])).tabs).toEqual([g('a')])
      expect(load(saved([g(null)])).tabs).toEqual([g(null)])
      expect(load(saved([g(5)])).tabs).toEqual([])
      expect(load(saved([{ kind: 'graph' }])).tabs).toEqual([])
    })
    it('open replaces focusId on an existing graph tab and activates it', () => {
      let s = [g('a'), n('x')].reduce(open, initialWorkspace)
      expect(s.activeKey).toBe('note:x')
      s = open(s, g('b'))
      expect(s.tabs.filter(t => t.kind === 'graph')).toEqual([g('b')])
      expect(s.activeKey).toBe('graph')
    })
    it('stores and validates an optional scope', () => {
      const s = [g('a')].reduce(open, initialWorkspace)
      const next = workspaceReducer(s, { type: 'setGraphScope', scope: 'whole' })
      expect(next.tabs).toEqual([{ ...g('a'), scope: 'whole' }])
      expect(workspaceReducer(next, { type: 'setGraphScope', scope: 'bogus' })).toBe(next)
      expect(load(saved([{ ...g('a'), scope: 'whole' }])).tabs).toEqual([{ ...g('a'), scope: 'whole' }])
      expect(load(saved([{ ...g('a'), scope: 'around' }])).tabs).toHaveLength(1)
      expect(load(saved([{ ...g('a'), scope: 'x' }])).tabs).toEqual([])
      expect(load(saved([g('a')])).tabs).toEqual([g('a')])
    })
    it('open with a new focus resets scope, the same focus keeps it, and prune keeps it', () => {
      let s = workspaceReducer([g('a')].reduce(open, initialWorkspace), { type: 'setGraphScope', scope: 'whole' })
      expect(open(s, g('a')).tabs).toEqual([{ ...g('a'), scope: 'whole' }])
      expect(open(s, g('b')).tabs).toEqual([g('b')])
      expect(workspaceReducer(s, { type: 'pruneNotes', existingIds: [] }).tabs).toEqual([{ ...g(null), scope: 'whole' }])
    })
    it('setVault keeps the graph tab with focusId null', () => {
      const s = [g('a'), n('x')].reduce(open, initialWorkspace)
      const next = workspaceReducer(s, { type: 'setVault', vaultId: 'v2' })
      expect(next.tabs).toEqual([g(null)])
    })
    it('pruneNotes clears focusId when the note is gone', () => {
      const s = [g('a')].reduce(open, initialWorkspace)
      expect(workspaceReducer(s, { type: 'pruneNotes', existingIds: ['b'] }).tabs).toEqual([g(null)])
      expect(workspaceReducer(s, { type: 'pruneNotes', existingIds: ['a'] }).tabs).toEqual([g('a')])
    })
  })
})
