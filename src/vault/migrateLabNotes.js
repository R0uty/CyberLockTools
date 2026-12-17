import { readWorkspaceCases } from '../utils/labWorkspace.js'
import { createNote, sanitizeFileName, serializeFrontmatter } from './note.js'

export const MIGRATION_KEY = 'migration:lab-notes:v1'
export const LAB_NOTES_VAULT_ID = 'vault:lab-notes'

const UNTITLED = 'Untitled case'
const NO_NOTES = '_No notes were saved with this case._'

function caseTitle(caseFile) {
  const title = typeof caseFile.title === 'string' ? caseFile.title.trim() : ''
  return title || UNTITLED
}

export function caseToNote(caseFile, vaultId, path) {
  const frontmatter = {
    source: 'lab-notes',
    flow: caseFile.flowLabel,
    stage: caseFile.currentStageLabel,
    tags: caseFile.tags,
    created: caseFile.createdAt,
    evidence: caseFile.evidenceCount,
    decisions: caseFile.decisionCount,
    snapshot: caseFile.snapshot,
  }
  // JSON round trip drops undefined values (also nested), which js-yaml cannot dump.
  const data = JSON.parse(JSON.stringify(frontmatter))
  const notes = typeof caseFile.notes === 'string' && caseFile.notes.trim() ? caseFile.notes : NO_NOTES
  const content = `# ${caseTitle(caseFile)}\n\n${notes}\n`
  return createNote({
    id: `case:${caseFile.id}`,
    vaultId,
    path,
    body: serializeFrontmatter(data, content),
  })
}

function freePath(title, taken) {
  const base = `Cases/${sanitizeFileName(title)}`
  let path = `${base}.md`
  for (let n = 2; taken.has(path); n += 1) path = `${base} (${n}).md`
  return path
}

// Imports every case whose `case:<id>` note is missing into the Lab Notes vault (created if
// missing), each at a free path. Cases without an id, or already imported, are skipped.
async function importCases(store, cases) {
  const vaults = await store.listVaults()
  if (!vaults.some((v) => v.id === LAB_NOTES_VAULT_ID)) {
    await store.createVault({ id: LAB_NOTES_VAULT_ID, name: 'Lab Notes (imported)', kind: 'personal' })
  }

  const taken = new Set((await store.listNotes(LAB_NOTES_VAULT_ID)).map((n) => n.path))
  let migrated = 0
  let skipped = 0
  for (const caseFile of cases) {
    if (!caseFile || !caseFile.id) {
      skipped += 1
      continue
    }
    if (await store.getNote(`case:${caseFile.id}`)) {
      skipped += 1
      continue
    }
    const path = freePath(caseTitle(caseFile), taken)
    taken.add(path)
    await store.putNote(caseToNote(caseFile, LAB_NOTES_VAULT_ID, path))
    migrated += 1
  }
  return { migrated, skipped }
}

export async function migrateLabNotes(store, readCases = readWorkspaceCases) {
  if (await store.getMeta(MIGRATION_KEY)) return { migrated: 0, skipped: 0, vaultId: null }

  const cases = readCases()
  if (!Array.isArray(cases) || cases.length === 0) {
    await store.setMeta(MIGRATION_KEY, { at: new Date().toISOString(), migrated: 0 })
    return { migrated: 0, skipped: 0, vaultId: null }
  }

  const { migrated, skipped } = await importCases(store, cases)
  await store.setMeta(MIGRATION_KEY, { at: new Date().toISOString(), migrated })
  return { migrated, skipped, vaultId: LAB_NOTES_VAULT_ID }
}

/**
 * Imports the Lab Notes cases not yet in the vault, whether or not the first migration ran
 * (used before turning the lock on, so no case is left in plain localStorage). Sets the
 * migration marker if absent so the startup migration does not import again.
 *
 * @returns {Promise<number>} how many cases were imported
 */
export async function importRemainingLabNotes(store, readCases = readWorkspaceCases) {
  const cases = readCases()
  let migrated = 0
  if (Array.isArray(cases) && cases.some((c) => c && c.id)) {
    ;({ migrated } = await importCases(store, cases))
  }
  if (!(await store.getMeta(MIGRATION_KEY))) {
    await store.setMeta(MIGRATION_KEY, { at: new Date().toISOString(), migrated })
  }
  return migrated
}
