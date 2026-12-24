// A vault as a zip of plain Markdown files in their folders, to open in Obsidian or any editor.
// Not encrypted: the dialog says so before it downloads.

import { IMAGE_FOLDER, prefixImagePaths } from '../vault/images.js'
import { sanitizeFileName } from '../vault/note.js'
import { createZip } from './zip.js'

const pad = (n) => String(n).padStart(2, '0')
const day = (date) => `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`

// The name carries only the date: a vault name often names the client.
export function exportFileName(date = new Date()) {
  return `Rootbook export ${day(date)}.zip`
}

// Names Windows will not create, whatever the extension.
const WINDOWS_RESERVED = /^(con|prn|aux|nul|com\d|lpt\d)$/i

function safeSegment(segment) {
  let name = sanitizeFileName(segment).replace(/[. ]+$/, '')
  if (!name || name === '.' || name === '..') name = 'Untitled'
  return WINDOWS_RESERVED.test(name) ? `_${name}` : name
}

// "Recon/nmap.md" → ["Recon", "nmap"]; empty, "." and ".." segments are dropped.
function safeParts(path) {
  const segments = String(path ?? '')
    .replace(/\\/g, '/')
    .split('/')
    .map((s) => s.trim())
    .filter((s) => s && s !== '.' && s !== '..')
  if (segments.length === 0) segments.push('Untitled')
  const last = segments.length - 1
  segments[last] = segments[last].replace(/\.md$/i, '')
  return segments.map(safeSegment)
}

/**
 * Zip entries for `notes` under one top folder named after the export. Names that clash once
 * made safe (ignoring case, as macOS and Windows do) get " (2)", " (3)"…
 *
 * @returns {{ name: string, data: string, date: Date }[]}
 */
export function exportEntries(notes, now = new Date()) {
  const top = exportFileName(now).replace(/\.zip$/, '')
  const taken = new Set()
  return notes.map((note) => {
    const parts = safeParts(note.path)
    const folder = parts.slice(0, -1).join('/')
    const base = parts[parts.length - 1]
    let name
    for (let n = 1; ; n += 1) {
      const file = `${n === 1 ? base : `${base} (${n})`}.md`
      name = `${top}/${folder ? `${folder}/` : ''}${file}`
      if (!taken.has(name.toLowerCase())) break
    }
    taken.add(name.toLowerCase())
    const updated = new Date(note.updatedAt)
    // Image paths are relative to the note's own folder.
    const body = prefixImagePaths(String(note.body ?? ''), '../'.repeat(parts.length - 1))
    return { name, data: body, date: Number.isNaN(updated.getTime()) ? now : updated }
  })
}

/** The zip bytes for a vault's notes and the images they use. */
export function buildMarkdownExport(notes, now = new Date(), images = []) {
  const top = exportFileName(now).replace(/\.zip$/, '')
  const files = images.map(({ name, data }) => ({ name: `${top}/${IMAGE_FOLDER}/${name}`, data, date: now }))
  return createZip([...exportEntries(notes, now), ...files])
}
