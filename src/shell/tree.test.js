import { describe, expect, it } from 'vitest'
import { buildTree, treeOrder } from './tree.js'

const note = (id, path) => ({ id, path, vaultId: 'v', body: '', createdAt: '', updatedAt: '' })

describe('buildTree', () => {
  it('nests folders and sorts folders first', () => {
    const t = buildTree([note('1', 'b.md'), note('2', 'Findings/F-03.md'), note('3', 'a.md'), note('4', 'Findings/Sub/x.md')])
    expect(t.map(x => x.name)).toEqual(['Findings', 'a', 'b'])
    expect(t[0].children.map(x => x.name)).toEqual(['Sub', 'F-03'])
    expect(t[0].children[0].path).toBe('Findings/Sub')
  })
  it('returns [] for no notes', () => { expect(buildTree([])).toEqual([]) })
})

describe('treeOrder', () => {
  it('puts folders first, then names', () => {
    expect(treeOrder([note('b', 'b.md'), note('a', 'Z/a.md'), note('c', 'A.md')])).toEqual(['a', 'c', 'b'])
  })
  it('walks nested folders depth-first and keeps same-name files apart', () => {
    expect(treeOrder([note('1', 'x.md'), note('2', 'B/x.md'), note('3', 'A/x.md'), note('4', 'A/S/y.md')])).toEqual(['4', '3', '2', '1'])
  })
})
