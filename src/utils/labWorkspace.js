import { readLocalValue, removeLocalValue } from './localStorage'

// The classic Lab Notes screen kept its case files here, in plain text. The screen is gone;
// these remain so the cases can be imported into the vault (migrateLabNotes) and then cleared
// when the vault is locked (lockLifecycle).
export const LAB_WORKSPACE_STORAGE_KEY = 'lab-workspace-cases'

function parseJsonValue(rawValue, fallback) {
  try {
    const parsed = JSON.parse(rawValue)
    return parsed ?? fallback
  } catch {
    return fallback
  }
}

function normalizeCaseFile(caseFile) {
  if (!caseFile || typeof caseFile !== 'object') {
    return null
  }

  return {
    ...caseFile,
    tags: Array.isArray(caseFile.tags) ? caseFile.tags.filter(Boolean) : [],
    snapshot: caseFile.snapshot && typeof caseFile.snapshot === 'object' ? caseFile.snapshot : {}
  }
}

export function readWorkspaceCases() {
  const rawValue = readLocalValue(LAB_WORKSPACE_STORAGE_KEY, '[]')
  const parsed = parseJsonValue(rawValue, [])

  if (!Array.isArray(parsed)) {
    return []
  }

  return parsed
    .map(normalizeCaseFile)
    .filter(Boolean)
    .sort((a, b) => new Date(b.updatedAt || b.createdAt || 0).getTime() - new Date(a.updatedAt || a.createdAt || 0).getTime())
}

export function clearWorkspaceCases() {
  removeLocalValue(LAB_WORKSPACE_STORAGE_KEY)
  return []
}
