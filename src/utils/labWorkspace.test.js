/* @vitest-environment jsdom */

import { describe, expect, it, beforeEach } from 'vitest'
import { LAB_WORKSPACE_STORAGE_KEY, clearWorkspaceCases, readWorkspaceCases } from './labWorkspace'

describe('labWorkspace (what is left for the import)', () => {
  beforeEach(() => {
    window.localStorage.clear()
  })

  it('reads saved cases newest first and fills in missing tags and snapshot', () => {
    window.localStorage.setItem(LAB_WORKSPACE_STORAGE_KEY, JSON.stringify([
      { id: 'old', title: 'Old', updatedAt: '2026-01-01T00:00:00Z' },
      null,
      { id: 'new', title: 'New', tags: ['recon', ''], updatedAt: '2026-02-01T00:00:00Z', snapshot: { selectedFlow: 'recon' } },
    ]))
    const cases = readWorkspaceCases()
    expect(cases.map((c) => c.id)).toEqual(['new', 'old'])
    expect(cases[0].tags).toEqual(['recon'])
    expect(cases[1]).toMatchObject({ tags: [], snapshot: {} })
  })

  it('reads nothing from missing, broken or non-list data', () => {
    expect(readWorkspaceCases()).toEqual([])
    window.localStorage.setItem(LAB_WORKSPACE_STORAGE_KEY, '{not json')
    expect(readWorkspaceCases()).toEqual([])
    window.localStorage.setItem(LAB_WORKSPACE_STORAGE_KEY, '{"id":"x"}')
    expect(readWorkspaceCases()).toEqual([])
  })

  it('clears the saved cases', () => {
    window.localStorage.setItem(LAB_WORKSPACE_STORAGE_KEY, JSON.stringify([{ id: 'a' }]))
    expect(clearWorkspaceCases()).toEqual([])
    expect(window.localStorage.getItem(LAB_WORKSPACE_STORAGE_KEY)).toBeNull()
  })
})
