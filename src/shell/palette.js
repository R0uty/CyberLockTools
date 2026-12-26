import { canEncrypt } from '../utils/browserCrypto.js'
import { TOOL_SLUGS } from '../blocks/toolSlugs.js'
import { titleFromPath } from '../vault/note.js'
import { flowList } from '../flows/flowTemplates.js'
import { THEMES, THEME_LABELS } from './theme.js'

// Library views, in the order the left pane lists them.
export const VIEW_LABELS = {
  tools: 'Tools',
  'tool-guides': 'Pentesting tools',
  skills: 'Skills',
  about: 'About',
}

export const LIBRARY = Object.keys(VIEW_LABELS)

const MAX_RESULTS = 50

// Before anything is typed, the long groups show only this many, so the short ones are in sight too.
const LONG_GROUPS = new Set(['Notes', 'Insert block', 'Tools', 'Flows'])
const LONG_GROUP_PREVIEW = 6

// A command's `run` is plain data; the Shell decides what it does.
export function buildCommands({ notes, canInsert, hasVault = false, encrypted = false, canLock = false }) {
  const commands = []
  for (const note of notes) {
    commands.push({ id: `note:${note.id}`, label: titleFromPath(note.path), group: 'Notes', run: { type: 'note', noteId: note.id } })
  }
  // After the notes, so Enter on the untouched list opens one rather than making one.
  if (hasVault) commands.push({ id: 'action:new-note', label: 'New note', group: 'Actions', run: { type: 'newNote' } })
  const tools = Object.entries(TOOL_SLUGS)
  if (canInsert) {
    for (const [title, slug] of tools) {
      commands.push({ id: `insert:${slug}`, label: `Insert ${title} block`, group: 'Insert block', run: { type: 'insert', slug } })
    }
  }
  for (const [title, slug] of tools) {
    commands.push({ id: `tool:${slug}`, label: title, group: 'Tools', run: { type: 'tool', title } })
  }
  for (const [view, label] of Object.entries(VIEW_LABELS)) {
    commands.push({ id: `view:${view}`, label, group: 'Views', run: { type: 'view', view } })
  }
  if (hasVault) {
    for (const flow of flowList()) {
      commands.push({ id: `flow:${flow.key}`, label: `New note from flow: ${flow.label}`, group: 'Flows', run: { type: 'flowNote', key: flow.key } })
    }
  }
  if (hasVault) {
    commands.push({ id: 'action:graph', label: 'Open graph', group: 'Navigate', run: { type: 'graph' } })
    commands.push({ id: 'action:findings', label: 'Open findings', group: 'Navigate', run: { type: 'findings' } })
  }
  if (hasVault) {
    commands.push({ id: 'action:search', label: 'Search notes', group: 'Search', run: { type: 'search' } })
  }
  if (hasVault) {
    commands.push({ id: 'engagement:new', label: 'New engagement', group: 'Engagement', run: { type: 'newEngagement' } })
    commands.push({ id: 'engagement:finding', label: 'New finding', group: 'Engagement', run: { type: 'newFinding' } })
    commands.push({ id: 'engagement:report', label: 'Open report', group: 'Engagement', run: { type: 'openReport' } })
  }
  if (hasVault) {
    if (canEncrypt()) commands.push({ id: 'action:backup', label: 'Back up vault', group: 'Vault', run: { type: 'backup' } })
    commands.push({ id: 'action:export', label: 'Export as Markdown', group: 'Vault', run: { type: 'export' } })
    commands.push({ id: 'action:trash', label: 'Open trash', group: 'Vault', run: { type: 'trash' } })
    commands.push({ id: 'action:manage-vault', label: 'Rename or delete vault', group: 'Vault', run: { type: 'manageVault' } })
    commands.push({ id: 'action:unused-images', label: 'Remove unused images', group: 'Vault', run: { type: 'unusedImages' } })
  }
  commands.push({ id: 'action:import', label: 'Import notes or a scan', group: 'Vault', run: { type: 'import' } })
  if (canEncrypt()) commands.push({ id: 'action:restore', label: 'Restore backup', group: 'Vault', run: { type: 'restore' } })
  if (canLock) {
    const label = encrypted ? 'Lock settings' : 'Lock notes with a passphrase'
    commands.push({ id: 'action:lock', label, group: 'Vault', run: { type: 'lock' } })
  }
  if (encrypted) {
    commands.push({ id: 'action:lock-now', label: 'Lock now', group: 'Vault', run: { type: 'lockNow' } })
  }
  for (const theme of THEMES) {
    commands.push({ id: `theme:${theme}`, label: `Theme: ${THEME_LABELS[theme]}`, group: 'Settings', run: { type: 'theme', theme } })
  }
  return commands
}

const isWordChar = (char) => /[a-z0-9]/i.test(char)

// 0: prefix, 1: starts at a word, 2: scattered subsequence, null: no match.
function matchTier(label, query) {
  if (label.startsWith(query)) return 0
  let at = label.indexOf(query, 1)
  while (at !== -1) {
    if (!isWordChar(label[at - 1])) return 1
    at = label.indexOf(query, at + 1)
  }
  let i = 0
  for (const char of label) {
    if (char === query[i]) i += 1
    if (i === query.length) return 2
  }
  return null
}

export function rankCommands(commands, query) {
  const q = String(query ?? '').trim().toLowerCase()
  if (!q) {
    const shown = {}
    return commands.filter(({ group }) => {
      shown[group] = (shown[group] ?? 0) + 1
      return !LONG_GROUPS.has(group) || shown[group] <= LONG_GROUP_PREVIEW
    })
  }
  const scored = []
  commands.forEach((command, index) => {
    const tier = matchTier(command.label.toLowerCase(), q)
    if (tier !== null) scored.push({ command, tier, index })
  })
  scored.sort((a, b) => a.tier - b.tier || a.command.label.length - b.command.label.length || a.index - b.index)
  return scored.slice(0, MAX_RESULTS).map((entry) => entry.command)
}

// Loaded on demand so js-yaml and the adapters stay out of the main bundle.
// Secret fields are never written to the note, so they are left out of the defaults.
// The block starts with the output of one run on the defaults, so a generator shows a result at once;
// a run that throws, rejects or reports an error leaves the output empty.
export async function blockTextFor(slug) {
  const [{ serializeBlock }, { loadAdapter }] = await Promise.all([
    import('../blocks/blockFormat.js'),
    import('../blocks/adapters.js'),
  ])
  const adapter = await loadAdapter(slug).catch(() => null)
  // An empty block reads as `input: {}`.
  if (!adapter) return '```tool:' + slug + '\n```'
  const secrets = new Set(adapter.fields.filter((field) => field.secret).map((field) => field.name))
  const input = Object.fromEntries(Object.entries(adapter.defaults ?? {}).filter(([name]) => !secrets.has(name)))
  const result = await Promise.resolve()
    .then(() => adapter.run({ ...adapter.defaults }))
    .catch(() => null)
  const output = typeof result?.output === 'string' ? result.output : ''
  return serializeBlock(slug, { input, output })
}
