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
