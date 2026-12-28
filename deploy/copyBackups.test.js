import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { copyFileSync, existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { copyNew, copyRound, unitFiles } from './copyBackups.js'
import { openNotesDb } from './notesDb.js'

const root = mkdtempSync(join(tmpdir(), 'rb-copies-'))
const good = join(root, 'good.db')
const live = openNotesDb(join(root, 'live.db'))
await live.backupTo(good)
live.close()
afterAll(() => rmSync(root, { recursive: true, force: true }))

const day = (n) => `notes-${new Date(Date.UTC(2026, 0, n)).toISOString().slice(0, 10)}.db`
const at = (n) => Date.UTC(2026, 0, n, 12)
const source = (names, damaged = []) => ({
  list: async () => [...names, 'unfinished.tmp', '../evil.db', ''],
  fetch: vi.fn(async (name, to) => {
    if (damaged.includes(name)) writeFileSync(to, readFileSync(good).subarray(0, 9000))
    else copyFileSync(good, to)
  }),
})
const off = { list: async () => { throw new Error('No route to host') }, fetch: vi.fn() }
const quiet = { log: () => {} }

describe('copying the server backups', () => {
  let folder
  beforeEach(() => {
    folder = join(mkdtempSync(join(root, 'to-')), 'copies')
  })

  it('fetches what is missing, readable only by the user', async () => {
    expect(await copyNew(source([day(1), day(2)]), folder)).toEqual([day(2), day(1)])
    expect(readdirSync(folder)).toEqual([day(1), day(2)])
    expect(statSync(join(folder, day(1))).mode & 0o777).toBe(0o600)
    expect(statSync(folder).mode & 0o777).toBe(0o700)

    const next = source([day(1), day(2), day(3)])
    expect(await copyNew(next, folder)).toEqual([day(3)])
    expect(next.fetch).toHaveBeenCalledTimes(1)
  })

  it('keeps copies that are gone from the server, up to 60', async () => {
    await copyNew(source([day(1)]), folder)
    await copyNew(source([]), folder)
    expect(readdirSync(folder)).toEqual([day(1)])

    const many = Array.from({ length: 62 }, (_, i) => day(i + 1))
    await copyNew(source(many), folder)
    expect(readdirSync(folder)).toEqual(many.slice(2))
    // The dropped ones are not fetched again.
    expect(await copyNew(source(many), folder)).toEqual([])
  })

  it('does not keep a damaged file, and still fetches the others', async () => {
    await expect(copyNew(source([day(1), day(2), day(3)], [day(2)]), folder)).rejects.toThrow(`${day(2)} could not be copied whole`)
    expect(readdirSync(folder)).toEqual([day(1), day(3)])
  })

  it('stays quiet while the newest copy is recent, then warns once a day until it works again', async () => {
    const warn = vi.fn(async () => {})
    expect(await copyRound(source([day(1)]), folder, { ...quiet, warn, now: at(1) })).toBe(true)
    expect(await copyRound(off, folder, { ...quiet, warn, now: at(4) })).toBe(true)
    expect(warn).not.toHaveBeenCalled()

    expect(await copyRound(off, folder, { ...quiet, warn, now: at(5) })).toBe(false)
    expect(await copyRound(off, folder, { ...quiet, warn, now: at(5) + 1000 })).toBe(false)
    expect(warn).toHaveBeenCalledTimes(1)
    expect(warn.mock.calls[0][0]).toBe('The newest copy on this computer is from 2026-01-01. No route to host')
    await copyRound(off, folder, { ...quiet, warn, now: at(6) })
    expect(warn).toHaveBeenCalledTimes(2)

    expect(await copyRound(source([day(6)]), folder, { ...quiet, warn, now: at(6) })).toBe(true)
    expect(existsSync(join(folder, '.last-warning'))).toBe(false)
  })

  it('warns when the server stopped making backups, and at once when there is no copy at all', async () => {
    const warn = vi.fn(async () => {})
    await copyRound(source([day(1)]), folder, { ...quiet, warn, now: at(9) })
    expect(warn.mock.calls[0][0]).toContain('The server has no newer backup')
    await copyRound(off, join(folder, 'new'), { ...quiet, warn, now: at(9) })
    expect(warn.mock.calls[1][0]).toContain('There is no copy on this computer yet.')
  })

  it('tries the warning again when it could not be shown', async () => {
    const warn = vi.fn(async () => { throw new Error('no desktop') })
    await copyRound(off, folder, { ...quiet, warn })
    await copyRound(off, folder, { ...quiet, warn })
    expect(warn).toHaveBeenCalledTimes(2)
  })

  it('quotes paths for systemd', () => {
    const units = unitFiles({ node: '/usr/bin/node', script: '/home/a b/c.mjs', server: 'me@server', folder: '/x/100% $HOME' })
    expect(units['rootbook-backup-copy.service']).toContain('"/home/a b/c.mjs" "me@server" "/x/100%% $$HOME"')
  })
})
