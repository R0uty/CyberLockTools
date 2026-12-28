import { describe, expect, it } from 'vitest'
import { buildTree, itemKey, treeOrder } from './tree.js'

const note = (id, path) => ({ id, path, vaultId: 'v', body: '', createdAt: '', updatedAt: '' })

describe('buildTree', () => {
  it('nests folders and sorts folders first', () => {
    const t = buildTree([note('1', 'b.md'), note('2', 'Findings/F-03.md'), note('3', 'a.md'), note('4', 'Findings/Sub/x.md')])
    expect(t.map(x => x.name)).toEqual(['Findings', 'a', 'b'])
    expect(t[0].children.map(x => x.name)).toEqual(['Sub', 'F-03'])
    expect(t[0].children[0].path).toBe('Findings/Sub')
  })
  it('orders names that differ only in case the same way every time', () => {
    const a = note('1', 'readme.md')
    const b = note('2', 'README.md')
    expect(buildTree([a, b])).toEqual(buildTree([b, a]))
  })
  it('gives a folder and a note with the same path different keys', () => {
    const keys = buildTree([note('1', 'a.md'), note('2', 'a.md/b.md')]).map(itemKey)
    expect(new Set(keys).size).toBe(2)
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
