// Reads a folder of Markdown files (an Obsidian vault, or an unpacked Rootbook export) and says
// what importing it would do. Nothing is stored here.
import { checkImage, MAX_IMAGE_BYTES } from '../vault/images.js'
import { numberedPath } from '../vault/kept.js'
import { codeRanges } from '../vault/links.js'
import { frontmatterEnd, normalizePath, sanitizeFileName } from '../vault/note.js'

export const MAX_FOLDER_BYTES = 250 * 1024 * 1024
const MAX_NOTE_BYTES = 5 * 1024 * 1024

const NOTE_FILE = /\.(md|markdown)$/i
const IMAGE_FILE = /\.(png|jpe?g|gif|webp|svg|bmp|avif|tiff?|heic)$/i
const EMBED = /!\[\[([^[\]\n|#]+)(?:#[^[\]\n|]*)?(?:\|([^[\]\n]*))?\]\]/g
const IMAGE_LINK = /!\[([^[\]\n]*)\]\([ \t]*(?:<([^<>\n]+)>|([^\s()<>]*(?:\([^\s()]*\)[^\s()]*)*))(?:[ \t]+(?:"[^"\n]*"|'[^'\n]*'))?[ \t]*\)/g
const OBSIDIAN_SIZE = /^\d+(x\d+)?$/

const folderOf = (path) => path.slice(0, path.lastIndexOf('/') + 1)
const nameOf = (path) => path.slice(path.lastIndexOf('/') + 1)

function join(folder, href) {
  const out = []
  for (const part of `${folder}${href}`.replace(/\\/g, '/').split('/')) {
    if (part === '..') out.pop()
    else if (part && part !== '.') out.push(part)
  }
  return out.join('/')
}

const decode = (href) => {
  try {
    return decodeURIComponent(href)
  } catch {
    return href
  }
}

/** The first of `path`, `path 2`, `path 3`… not in `taken` (lowercase paths), which it joins. */
export function freePath(path, taken) {
  let n = 1
  while (taken.has(numberedPath(path, n).toLowerCase())) n += 1
  const free = numberedPath(path, n)
  taken.add(free.toLowerCase())
  return free
}

// Finds a file as the note's app would: from the note's folder, from the top, then by bare name.
function finder(paths) {
  const byPath = new Map()
  const byName = new Map()
  for (const path of [...paths].sort((a, b) => a.length - b.length || a.localeCompare(b))) {
    if (!byPath.has(path.toLowerCase())) byPath.set(path.toLowerCase(), path)
    const name = nameOf(path).toLowerCase()
    if (!byName.has(name)) byName.set(name, path)
  }
  return (href, folder) => byPath.get(join(folder, href).toLowerCase())
    ?? byPath.get(join('', href).toLowerCase())
    ?? (/[\\/]/.test(href) ? undefined : byName.get(href.toLowerCase()))
}

// The image links in `body`, outside code and frontmatter: where each is and the file it means.
function imageLinks(body, folder, find) {
  const start = frontmatterEnd(body)
  const code = codeRanges(body, start)
  const links = []
  const add = (match, href, caption) => {
    const from = match.index
    const to = from + match[0].length
    if (code.some(([a, b]) => from < b && to > a)) return
    // Already on the web or inside the link itself.
    if (!href || /^(?:[a-z][a-z\d+.-]*:|\/\/)/i.test(href)) return
    const clean = href.trim()
    const path = find(clean, folder) ?? find(clean.replace(/[?#].*$/, ''), folder)
    if (path || IMAGE_FILE.test(clean)) links.push({ from, to, path, caption: caption || nameOf(path ?? clean) })
  }
  for (const m of body.matchAll(EMBED)) add(m, m[1], OBSIDIAN_SIZE.test(m[2] ?? '') ? '' : m[2] && `${m[2]}.png`)
  for (const m of body.matchAll(IMAGE_LINK)) add(m, decode(m[2] ?? m[3] ?? ''), m[1] && `${m[1].replace(/\|\d+(x\d+)?$/, '')}.png`)
  return links.sort((a, b) => a.from - b.from)
}

async function imageProblem(file) {
  if (file.size > MAX_IMAGE_BYTES) return 'over 10 MB'
  try {
    checkImage(new Uint8Array(await file.slice(0, 16).arrayBuffer()))
    return null
  } catch {
    return 'not a PNG, JPEG, GIF or WebP image'
  }
}

/**
 * @param {{ path: string, file: File }[]} files `path` starts with the chosen folder's name
 * @returns the vault name; notes `{ path, body, links }`; the image files they use, by path;
 *   how many notes got another name and how many images were not found; and what is left out
 */
export async function readFolder(files) {
  const visible = files
    .map(({ path, file }) => ({ path: path.slice(path.indexOf('/') + 1), top: path.slice(0, Math.max(0, path.indexOf('/'))), file }))
    .filter(({ path }) => !path.split('/').some((part) => part.startsWith('.')))
    .sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0))
  const noteFiles = visible.filter(({ path }) => NOTE_FILE.test(path))
  if (noteFiles.length === 0) throw new Error('There are no Markdown files (.md) in this folder.')
  if (noteFiles.reduce((sum, { file }) => sum + file.size, 0) > MAX_FOLDER_BYTES) {
    throw new Error('The notes in this folder are too large to import (over 250 MB).')
  }

  const others = new Map(visible.filter(({ path }) => !NOTE_FILE.test(path)).map(({ path, file }) => [path, file]))
  const find = finder(others.keys())
  const skipped = []
  const notes = []
  const taken = new Set()
  let renamed = 0
  let missing = 0
  for (const { path, file } of noteFiles) {
    if (file.size > MAX_NOTE_BYTES) {
      skipped.push({ path, reason: 'over 5 MB' })
      continue
    }
    let body
    let clean
    try {
      body = new TextDecoder('utf-8', { fatal: true }).decode(await file.arrayBuffer()).replace(/\r\n?/g, '\n')
      if (body.includes('\0')) throw new Error('binary')
    } catch {
      skipped.push({ path, reason: 'not UTF-8 text' })
      continue
    }
    const wanted = path.replace(NOTE_FILE, '')
    try {
      clean = normalizePath(`${wanted.split('/').map(sanitizeFileName).join('/')}.md`)
    } catch {
      skipped.push({ path, reason: 'its name cannot be used' })
      continue
    }
    const free = freePath(clean, taken)
    if (free !== `${wanted}.md`) renamed += 1
    const links = imageLinks(body, folderOf(path), find)
    missing += links.filter((link) => !link.path).length
    notes.push({ path: free, body, links: links.filter((link) => link.path) })
  }

  const used = new Set(notes.flatMap((note) => note.links.map((link) => link.path)))
  const images = new Map()
  for (const [path, file] of others) {
    let reason = 'not a note or an image'
    if (used.has(path)) reason = await imageProblem(file)
    else if (IMAGE_FILE.test(path)) reason = 'no note shows it'
    if (reason) skipped.push({ path, reason })
    else images.set(path, file)
  }
  return { name: visible[0].top.trim() || 'Imported notes', notes, images, renamed, missing, skipped }
}
