import { titleFromPath } from './note.js'

const pad = (n) => String(n).padStart(2, '0')

/**
 * Where text that clashed with a newer version of `path` is kept: the same folder,
 * `<title> (conflict YYYY-MM-DD HHmm).md` in local time, then ` 2`, ` 3`… for `n` above 1.
 */
export function conflictPath(path, date, n = 1) {
  const folder = path.includes('/') ? path.slice(0, path.lastIndexOf('/') + 1) : ''
  const stamp = `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}${pad(date.getMinutes())}`
  return `${folder}${titleFromPath(path)} (conflict ${stamp})${n > 1 ? ` ${n}` : ''}.md`
}
