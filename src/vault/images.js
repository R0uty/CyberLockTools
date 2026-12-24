// Images in notes. The bytes live in the store, keyed by vault and name; a note refers to one
// as `![caption](attachments/img-<32 hex>.png)`.
// See docs/superpowers/specs/2026-12-24-rootbook-note-images-design.md.

export const IMAGE_FOLDER = 'attachments'
export const MAX_IMAGE_BYTES = 10 * 1024 * 1024
export const IMAGE_ACCEPT = 'image/png,image/jpeg,image/gif,image/webp'

const NAME = 'img-[0-9a-f]{32}\\.(?:png|jpg|gif|webp)'
const HREF = new RegExp(`^${IMAGE_FOLDER}/(${NAME})$`)
const REFS = new RegExp(`${IMAGE_FOLDER}/(${NAME})`, 'g')
const EXTENSIONS = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/gif': 'gif', 'image/webp': 'webp' }

const MESSAGES = {
  IMAGE_TOO_LARGE: 'This image is over 10 MB.',
  IMAGE_TYPE: 'Only PNG, JPEG, GIF and WebP images can be added.',
}

function coded(code) {
  const err = new Error(MESSAGES[code])
  err.code = code
  return err
}

/** The image name when `href` points at a stored image, else null. */
export const imageNameFromHref = (href) => HREF.exec(String(href ?? ''))?.[1] ?? null

/** Names of the stored images `text` mentions anywhere, code included. */
export function imageNamesIn(text) {
  return new Set([...String(text ?? '').matchAll(REFS)].map((m) => m[1]))
}

/** Puts `prefix` (such as `../`) before every image path in `text`. */
export const prefixImagePaths = (text, prefix) => text.replace(REFS, (path) => prefix + path)

// The type the bytes themselves show, or null: a claimed type or file name is never trusted.
export function imageType(bytes) {
  const has = (at, ...values) => values.every((v, i) => bytes[at + i] === v)
  if (has(0, 0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a)) return 'image/png'
  if (has(0, 0xff, 0xd8, 0xff)) return 'image/jpeg'
  if (has(0, 0x47, 0x49, 0x46, 0x38)) return 'image/gif'
  if (has(0, 0x52, 0x49, 0x46, 0x46) && has(8, 0x57, 0x45, 0x42, 0x50)) return 'image/webp'
  return null
}

/** The type of `bytes`; throws when they are not an image Rootbook keeps. */
export function checkImage(bytes) {
  if (bytes.length > MAX_IMAGE_BYTES) throw coded('IMAGE_TOO_LARGE')
  const type = imageType(bytes)
  if (!type) throw coded('IMAGE_TYPE')
  return type
}

// Random, because a name stays readable under the vault lock.
function newImageName(type) {
  const hex = [...crypto.getRandomValues(new Uint8Array(16))].map((b) => b.toString(16).padStart(2, '0')).join('')
  return `img-${hex}.${EXTENSIONS[type]}`
}

/** Checks and stores `file`; resolves to the new image's name. */
export async function addImage(store, vaultId, file) {
  if (file.size > MAX_IMAGE_BYTES) throw coded('IMAGE_TOO_LARGE')
  const data = new Uint8Array(await file.arrayBuffer())
  const type = checkImage(data)
  const name = newImageName(type)
  await store.putImage({ vaultId, name, type, data })
  return name
}

/** Stores an image from a backup under its own name, checked as if it had just been added. */
export async function restoreImage(store, vaultId, { name, data }) {
  if (!imageNameFromHref(`${IMAGE_FOLDER}/${name}`)) throw coded('IMAGE_TYPE')
  await store.putImage({ vaultId, name, type: checkImage(data), data })
}

/** The image an "Edit image" at line `line` (1-based) means: on it, else the nearest above, else the first below. */
export function imageNearLine(text, line) {
  const lines = String(text ?? '').split('\n')
  const at = (i) => [...imageNamesIn(lines[i])]
  for (let i = Math.min(line, lines.length) - 1; i >= 0; i--) if (at(i).length) return at(i)[0]
  for (let i = line; i < lines.length; i++) if (at(i).length) return at(i)[0]
  return null
}

const pad = (n) => String(n).padStart(2, '0')

/** The Markdown for a stored image: captioned with the file's name, or the time for a pasted one. */
export function imageMarkdown(name, fileName = '', now = new Date()) {
  // Browsers name every pasted screenshot `image.png`.
  const given = /^image\.\w+$/i.test(fileName) ? '' : fileName.replace(/\.\w+$/, '').replace(/[[\]\\`<>!*_\s]+/g, ' ').trim()
  const stamp = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())} ${pad(now.getHours())}:${pad(now.getMinutes())}`
  return `![${given || `Screenshot ${stamp}`}](${IMAGE_FOLDER}/${name})`
}

/** The images `notes` use, and how many of them are missing or would not open. */
export async function collectImages(store, vaultId, notes) {
  const images = []
  let missing = 0
  for (const name of imageNamesIn(notes.map((n) => n.body).join('\n'))) {
    const image = await store.getImage(vaultId, name).catch(() => null)
    if (image) images.push(image)
    else missing += 1
  }
  return { images, missing }
}

/** Names of the vault's stored images that none of `texts` mentions. */
export async function unusedImages(store, vaultId, texts) {
  const used = imageNamesIn(texts.join('\n'))
  return (await store.listImageNames(vaultId)).filter((name) => !used.has(name))
}
