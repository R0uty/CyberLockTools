// A minimal zip writer: files are stored uncompressed, names are UTF-8. Enough for a folder of
// Markdown notes that any unzip tool, Finder, Explorer or Obsidian can open; no dependency.
// Format: PKWARE APPNOTE 6.3, local headers, central directory, end record (no zip64).

const encoder = new TextEncoder()

const CRC_TABLE = (() => {
  const table = new Uint32Array(256)
  for (let n = 0; n < 256; n += 1) {
    let c = n
    for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
    table[n] = c >>> 0
  }
  return table
})()

export function crc32(bytes) {
  let crc = 0xffffffff
  for (let i = 0; i < bytes.length; i += 1) crc = CRC_TABLE[(crc ^ bytes[i]) & 0xff] ^ (crc >>> 8)
  return (crc ^ 0xffffffff) >>> 0
}

// DOS date and time in local time; zip cannot hold dates before 1980.
function dosDateTime(date) {
  const d = date instanceof Date && !Number.isNaN(date.getTime()) ? date : new Date()
  if (d.getFullYear() < 1980) return { date: (1 << 5) | 1, time: 0 }
  return {
    date: ((d.getFullYear() - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate(),
    time: (d.getHours() << 11) | (d.getMinutes() << 5) | Math.floor(d.getSeconds() / 2),
  }
}

const UTF8_NAMES = 0x0800
const VERSION = 20

// Info-ZIP Unicode Path extra field (0x7075): old unzip tools ignore the UTF-8 flag but read
// this, so non-ASCII names come out right everywhere. Empty for plain ASCII names.
function unicodePathExtra(name) {
  if (name.every((b) => b < 0x80)) return new Uint8Array()
  const extra = new Uint8Array(4 + 5 + name.length)
  const view = new DataView(extra.buffer)
  view.setUint16(0, 0x7075, true)
  view.setUint16(2, 5 + name.length, true)
  extra[4] = 1
  view.setUint32(5, crc32(name), true)
  extra.set(name, 9)
  return extra
}

/**
 * @param {{ name: string, data: string | Uint8Array, date?: Date }[]} entries
 * @returns {Uint8Array}
 */
export function createZip(entries) {
  if (entries.length > 0xffff) throw new Error('Too many files for one zip.')
  const files = entries.map((entry) => {
    const name = encoder.encode(entry.name)
    const data = typeof entry.data === 'string' ? encoder.encode(entry.data) : entry.data
    return { name, extra: unicodePathExtra(name), data, crc: crc32(data), ...dosDateTime(entry.date) }
  })
  const localSize = files.reduce((sum, f) => sum + 30 + f.name.length + f.extra.length + f.data.length, 0)
  const centralSize = files.reduce((sum, f) => sum + 46 + f.name.length + f.extra.length, 0)
  if (localSize + centralSize + 22 > 0xffffffff) throw new Error('This export is too large for one zip.')
  const out = new Uint8Array(localSize + centralSize + 22)
  const view = new DataView(out.buffer)
  let at = 0
  const offsets = []

  for (const f of files) {
    offsets.push(at)
    view.setUint32(at, 0x04034b50, true)
    view.setUint16(at + 4, VERSION, true)
    view.setUint16(at + 6, UTF8_NAMES, true)
    view.setUint16(at + 8, 0, true)
    view.setUint16(at + 10, f.time, true)
    view.setUint16(at + 12, f.date, true)
    view.setUint32(at + 14, f.crc, true)
    view.setUint32(at + 18, f.data.length, true)
    view.setUint32(at + 22, f.data.length, true)
    view.setUint16(at + 26, f.name.length, true)
    view.setUint16(at + 28, f.extra.length, true)
    out.set(f.name, at + 30)
    out.set(f.extra, at + 30 + f.name.length)
    out.set(f.data, at + 30 + f.name.length + f.extra.length)
    at += 30 + f.name.length + f.extra.length + f.data.length
  }

  const centralStart = at
  files.forEach((f, i) => {
    view.setUint32(at, 0x02014b50, true)
    view.setUint16(at + 4, VERSION, true)
    view.setUint16(at + 6, VERSION, true)
    view.setUint16(at + 8, UTF8_NAMES, true)
    view.setUint16(at + 10, 0, true)
    view.setUint16(at + 12, f.time, true)
    view.setUint16(at + 14, f.date, true)
    view.setUint32(at + 16, f.crc, true)
    view.setUint32(at + 20, f.data.length, true)
    view.setUint32(at + 24, f.data.length, true)
    view.setUint16(at + 28, f.name.length, true)
    view.setUint16(at + 30, f.extra.length, true)
    // Comment, disk start, internal and external attributes: all zero.
    view.setUint32(at + 42, offsets[i], true)
    out.set(f.name, at + 46)
    out.set(f.extra, at + 46 + f.name.length)
    at += 46 + f.name.length + f.extra.length
  })

  view.setUint32(at, 0x06054b50, true)
  view.setUint16(at + 8, files.length, true)
  view.setUint16(at + 10, files.length, true)
  view.setUint32(at + 12, at - centralStart, true)
  view.setUint32(at + 16, centralStart, true)
  return out
}
