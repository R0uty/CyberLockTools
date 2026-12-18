import { describe, expect, it } from 'vitest'
import { crc32, createZip } from './zip.js'

const text = (bytes) => new TextDecoder().decode(bytes)

// Reads a zip back from its central directory, checking each local header agrees.
function readZip(bytes) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  let end = bytes.length - 22
  while (end >= 0 && view.getUint32(end, true) !== 0x06054b50) end -= 1
  expect(end).toBeGreaterThanOrEqual(0)
  const count = view.getUint16(end + 10, true)
  let at = view.getUint32(end + 16, true)
  const files = []
  for (let i = 0; i < count; i += 1) {
    expect(view.getUint32(at, true)).toBe(0x02014b50)
    const flags = view.getUint16(at + 8, true)
    const method = view.getUint16(at + 10, true)
    const time = view.getUint16(at + 12, true)
    const date = view.getUint16(at + 14, true)
    const crc = view.getUint32(at + 16, true)
    const size = view.getUint32(at + 20, true)
    const nameLength = view.getUint16(at + 28, true)
    const extraLength = view.getUint16(at + 30, true)
    const commentLength = view.getUint16(at + 32, true)
    const local = view.getUint32(at + 42, true)
    const name = text(bytes.subarray(at + 46, at + 46 + nameLength))
    expect(view.getUint32(local, true)).toBe(0x04034b50)
    const localName = view.getUint16(local + 26, true)
    const localExtra = view.getUint16(local + 28, true)
    const start = local + 30 + localName + localExtra
    const data = bytes.subarray(start, start + size)
    const extra = bytes.subarray(at + 46 + nameLength, at + 46 + nameLength + extraLength)
    files.push({ name, flags, method, time, date, crc, data, extra })
    at += 46 + nameLength + extraLength + commentLength
  }
  return files
}

describe('crc32', () => {
  it('matches the standard check values', () => {
    expect(crc32(new TextEncoder().encode('The quick brown fox jumps over the lazy dog'))).toBe(0x414fa339)
    expect(crc32(new Uint8Array())).toBe(0)
  })
})

describe('createZip', () => {
  it('stores each file uncompressed with its UTF-8 name, CRC and size', () => {
    const when = new Date(2026, 11, 19, 14, 30, 42)
    const zip = createZip([
      { name: 'Export/Recon/nmap scan.md', data: '# Scan\nport 22 open\n', date: when },
      { name: 'Export/Café notes.md', data: 'é ✓', date: when },
    ])
    const files = readZip(zip)
    expect(files.map((f) => f.name)).toEqual(['Export/Recon/nmap scan.md', 'Export/Café notes.md'])
    for (const f of files) {
      expect(f.method).toBe(0)
      expect(f.flags & 0x0800).toBe(0x0800)
      expect(f.crc).toBe(crc32(f.data))
    }
    expect(text(files[0].data)).toBe('# Scan\nport 22 open\n')
    expect(text(files[1].data)).toBe('é ✓')
  })

  it('adds a Unicode Path field for non-ASCII names only, for old unzip tools', () => {
    const [ascii, accented] = readZip(createZip([{ name: 'plain.md', data: 'a' }, { name: 'Café.md', data: 'b' }]))
    expect(ascii.extra.length).toBe(0)
    const view = new DataView(accented.extra.buffer, accented.extra.byteOffset, accented.extra.byteLength)
    const name = new TextEncoder().encode('Café.md')
    expect(view.getUint16(0, true)).toBe(0x7075)
    expect(view.getUint16(2, true)).toBe(5 + name.length)
    expect(accented.extra[4]).toBe(1)
    expect(view.getUint32(5, true)).toBe(crc32(name))
    expect(text(accented.extra.subarray(9))).toBe('Café.md')
  })

  it('writes the local date and time in DOS format', () => {
    const [f] = readZip(createZip([{ name: 'a.md', data: 'a', date: new Date(2026, 11, 19, 14, 30, 42) }]))
    expect(f.date).toBe(((2026 - 1980) << 9) | (12 << 5) | 19)
    expect(f.time).toBe((14 << 11) | (30 << 5) | 21)
  })

  it('clamps dates before 1980 and makes an empty archive', () => {
    const [f] = readZip(createZip([{ name: 'a.md', data: '', date: new Date(1970, 0, 1) }]))
    expect(f.date).toBe((0 << 9) | (1 << 5) | 1)
    expect(readZip(createZip([]))).toEqual([])
  })
})
