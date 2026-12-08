import { describe, it, expect } from 'vitest'
import { createMemoryStore } from './store.js'
import { parseFrontmatter } from './note.js'
import { migrateLabNotes, caseToNote, MIGRATION_KEY, LAB_NOTES_VAULT_ID } from './migrateLabNotes.js'

const cases = [
  { id: 'c1', title: 'Recon / api.acme.test: day 2', tags: ['recon'], createdAt: '2026-11-01T10:00:00.000Z', flowLabel: 'Recon', currentStageLabel: 'Subdomains', notes: 'found 14 hosts', evidenceCount: 2, decisionCount: 1, snapshot: { selectedFlow: 'recon' } },
  { id: 'c2', title: 'Same', tags: [], notes: '', snapshot: {} },
  { id: 'c3', title: 'Same', tags: [], notes: '', snapshot: {} },
  { title: 'no id', snapshot: {} },
]

describe('migrateLabNotes', () => {
  it('migrates cases into one vault with flat sanitized paths', async () => {
    const store = createMemoryStore()
    const r = await migrateLabNotes(store, () => cases)
    expect(r).toEqual({ migrated: 3, skipped: 1, vaultId: LAB_NOTES_VAULT_ID })
    const paths = (await store.listNotes(LAB_NOTES_VAULT_ID)).map(n => n.path)
    expect(paths).toContain('Cases/Recon - api.acme.test - day 2.md')
  })
  it('duplicate titles get numbered paths', async () => {
    const store = createMemoryStore()
    await migrateLabNotes(store, () => cases)
    const paths = (await store.listNotes(LAB_NOTES_VAULT_ID)).map(n => n.path)
    expect(paths).toEqual(expect.arrayContaining(['Cases/Same.md', 'Cases/Same (2).md']))
  })
  it('writes frontmatter, title and notes, keeping the snapshot', async () => {
    const store = createMemoryStore()
    await migrateLabNotes(store, () => cases)
    const note = await store.getNote('case:c1')
    const { data, content } = parseFrontmatter(note.body)
    expect(data).toMatchObject({ source: 'lab-notes', flow: 'Recon', stage: 'Subdomains', tags: ['recon'], evidence: 2, snapshot: { selectedFlow: 'recon' } })
    expect(content).toBe('# Recon / api.acme.test: day 2\n\nfound 14 hosts\n')
  })
  it('migration is idempotent', async () => {
    const store = createMemoryStore()
    await migrateLabNotes(store, () => cases)
    const again = await migrateLabNotes(store, () => cases)
    expect(again.migrated).toBe(0)
    expect(await store.listNotes(LAB_NOTES_VAULT_ID)).toHaveLength(3)
  })
  it('resumes after a partial run without duplicates', async () => {
    const store = createMemoryStore()
    await store.createVault({ id: LAB_NOTES_VAULT_ID, name: 'Lab Notes (imported)', kind: 'personal' })
    await store.putNote(caseToNote(cases[0], LAB_NOTES_VAULT_ID, 'Cases/x.md'))
    const r = await migrateLabNotes(store, () => cases)
    expect(r).toMatchObject({ migrated: 2, skipped: 2 })
  })
  it('does nothing visible when there are no cases', async () => {
    const store = createMemoryStore()
    expect(await migrateLabNotes(store, () => [])).toEqual({ migrated: 0, skipped: 0, vaultId: null })
    expect(await store.listVaults()).toEqual([])
    expect(await store.getMeta(MIGRATION_KEY)).toBeTruthy()
  })
  it('handles missing fields, blank titles and clashing paths', async () => {
    const store = createMemoryStore()
    const odd = [{ id: 'a', title: '  ', snapshot: { x: undefined, y: 1 } }, { id: 'b', title: 'Untitled case' }]
    const r = await migrateLabNotes(store, () => odd)
    expect(r.migrated).toBe(2)
    const paths = (await store.listNotes(LAB_NOTES_VAULT_ID)).map(n => n.path).sort()
    expect(paths).toEqual(['Cases/Untitled case (2).md', 'Cases/Untitled case.md'])
    const { content } = parseFrontmatter((await store.getNote('case:a')).body)
    expect(content).toBe('# Untitled case\n\n_No notes were saved with this case._\n')
  })
})
