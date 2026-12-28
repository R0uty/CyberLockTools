import { titleFromPath } from '../vault/note.js'

// Names that differ only in case or accents still get a fixed order.
const byName = (a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base' })
  || a.name.localeCompare(b.name) || (a.path < b.path ? -1 : 1)

/** One key per row. A folder may be called like a note ("a.md"), and a renamed note stays itself. */
export const itemKey = node => (node.type === 'folder' ? `folder:${node.path}` : `note:${node.noteId}`)

/** The keys of the rows shown, from top to bottom. */
export const visibleKeys = (nodes, collapsed) => nodes.flatMap(node => (
  node.type === 'folder' && !collapsed.has(node.path)
    ? [itemKey(node), ...visibleKeys(node.children, collapsed)]
    : [itemKey(node)]
))

function sortLevel(nodes) {
  const folders = nodes.filter(n => n.type === 'folder').sort(byName)
  const notes = nodes.filter(n => n.type === 'note').sort(byName)
  folders.forEach(f => { f.children = sortLevel(f.children) })
  return [...folders, ...notes]
}

export function buildTree(notes) {
  const root = []
  const folders = new Map()
  for (const note of notes) {
    const segments = note.path.split('/').filter(Boolean)
    let level = root
    let prefix = ''
    for (const segment of segments.slice(0, -1)) {
      prefix = prefix ? `${prefix}/${segment}` : segment
      let folder = folders.get(prefix)
      if (!folder) {
        folder = { type: 'folder', name: segment, path: prefix, children: [] }
        folders.set(prefix, folder)
        level.push(folder)
      }
      level = folder.children
    }
    level.push({ type: 'note', name: titleFromPath(note.path), path: note.path, noteId: note.id })
  }
  return sortLevel(root)
}

// Note ids in the order the file tree shows them: folders first, then names.
export function treeOrder(notes) {
  const ids = []
  const walk = nodes => {
    for (const node of nodes) {
      if (node.type === 'folder') walk(node.children)
      else ids.push(node.noteId)
    }
  }
  walk(buildTree(notes))
  return ids
}
