// Copies the home server's nightly backups to this computer over SSH, and warns on the desktop when
// that has not worked for days. One file with no other parts, so it runs from where it is installed:
//   node copyBackups.js install USER@SERVER [FOLDER]   set it up, looking every four hours
//   node copyBackups.js USER@SERVER FOLDER             copy what is new, once
import { execFile } from 'node:child_process'
import { chmodSync, copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join, resolve } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { fileURLToPath } from 'node:url'
import { promisify } from 'node:util'

const KEEP = 60
const WARN_AFTER_DAYS = 3
const DAY_MS = 24 * 60 * 60 * 1000
const NAME = /^notes-(\d{4}-\d{2}-\d{2})\.db$/
const REMOTE_FOLDER = 'rootbook/data/backups'
const SSH_OPTIONS = ['-o', 'BatchMode=yes', '-o', 'ConnectTimeout=15']
const WARNED = '.last-warning'

const run = promisify(execFile)
const backupsIn = (names) => names.filter((name) => NAME.test(name)).sort()

/** The server's side, over SSH: what is there, and fetching one file. */
export const overSsh = (server) => ({
  list: async () => (await run('ssh', [...SSH_OPTIONS, server, 'ls', REMOTE_FOLDER], { timeout: 60_000 })).stdout.split('\n'),
  fetch: (name, to) => run('scp', ['-q', ...SSH_OPTIONS, `${server}:${REMOTE_FOLDER}/${name}`, to], { timeout: 30 * 60_000 }),
})

/** Throws unless the file is a whole Rootbook database. */
export function checkCopy(file) {
  const db = new DatabaseSync(file)
  try {
    const [result] = Object.values(db.prepare('PRAGMA integrity_check').get())
    if (result !== 'ok') throw new Error(result)
    db.prepare('SELECT count(*) FROM notes').get()
  } finally {
    db.close()
  }
}

/**
 * Fetches the backups missing here and keeps the newest 60. A copy already here is never replaced,
 * and nothing is deleted because it is gone from the server. Resolves to the names added.
 */
export async function copyNew({ list, fetch }, folder) {
  mkdirSync(folder, { recursive: true, mode: 0o700 })
  const staging = join(folder, '.unfinished')
  const added = []
  try {
    const here = backupsIn(readdirSync(folder))
    const oldest = here.length >= KEEP ? here[0] : ''
    const missing = backupsIn(await list()).filter((name) => !here.includes(name) && name > oldest)
    // Newest first, so a damaged older one cannot hold it back.
    let failure = null
    for (const name of missing.reverse()) {
      rmSync(staging, { recursive: true, force: true })
      mkdirSync(staging, { mode: 0o700 })
      const file = join(staging, name)
      try {
        await fetch(name, file)
        checkCopy(file)
        chmodSync(file, 0o600)
        renameSync(file, join(folder, name))
        added.push(name)
      } catch (err) {
        failure ??= new Error(`${name} could not be copied whole: ${err.message}`)
      }
    }
    if (failure) throw failure
  } finally {
    rmSync(staging, { recursive: true, force: true })
  }
  for (const old of backupsIn(readdirSync(folder)).slice(0, -KEEP)) rmSync(join(folder, old))
  return added
}

/** What to tell the user, or null while the newest copy here is recent enough. */
export function warningFor(folder, now, reason) {
  const newest = backupsIn(readdirSync(folder)).at(-1)
  const day = newest && NAME.exec(newest)[1]
  if (day && now - Date.parse(day) < (WARN_AFTER_DAYS + 1) * DAY_MS) return null
  const state = day ? `The newest copy on this computer is from ${day}.` : 'There is no copy on this computer yet.'
  return `${state} ${reason ?? 'The server has no newer backup: see its log.'}`
}

const notify = (message) => run('notify-send', ['-u', 'critical', '-a', 'Rootbook', 'Rootbook backups are not being copied', message], { timeout: 10_000 })

/** One round. Resolves to false when the copies are out of date; shows that once a day. */
export async function copyRound(source, folder, { now = Date.now(), warn = notify, log = console.log } = {}) {
  let reason
  try {
    const added = await copyNew(source, folder)
    log(added.length ? `Copied ${added.join(', ')}` : 'Nothing new to copy')
  } catch (err) {
    // The server or the network may just be off for now.
    reason = String(err.stderr || err.message).trim()
    log(`Could not copy: ${reason}`)
  }
  mkdirSync(folder, { recursive: true, mode: 0o700 })
  const message = warningFor(folder, now, reason)
  const marker = join(folder, WARNED)
  if (!message) {
    rmSync(marker, { force: true })
    return true
  }
  log(message)
  const today = new Date(now).toISOString().slice(0, 10)
  if (!existsSync(marker) || readFileSync(marker, 'utf8') !== today) {
    try {
      await warn(message)
      writeFileSync(marker, today)
    } catch (err) {
      // Nobody is logged in to the desktop: the next round tries again.
      log(`Could not show the warning: ${err.message}`)
    }
  }
  return false
}

// systemd reads % and " specially.
const quoted = (value) => `"${value.replaceAll('%', '%%').replaceAll('$', '$$$$').replaceAll('\\', '\\\\').replaceAll('"', '\\"')}"`

export const unitFiles = ({ node, script, server, folder }) => ({
  'rootbook-backup-copy.service': `[Unit]
Description=Copy the Rootbook backups from the home server

[Service]
Type=oneshot
ExecStart=${[node, '--disable-warning=ExperimentalWarning', script, server, folder].map(quoted).join(' ')}
`,
  'rootbook-backup-copy.timer': `[Unit]
Description=Look for new Rootbook backups every four hours

[Timer]
OnCalendar=*-*-* 00/4:30:00
Persistent=true
RandomizedDelaySec=2min

[Install]
WantedBy=timers.target
`,
})

async function install(server, folder) {
  const home = homedir()
  const scripts = join(home, '.local/share/rootbook')
  const units = join(home, '.config/systemd/user')
  const script = join(scripts, 'copyBackups.mjs')
  mkdirSync(scripts, { recursive: true })
  mkdirSync(units, { recursive: true })
  copyFileSync(fileURLToPath(import.meta.url), script)
  for (const [name, text] of Object.entries(unitFiles({ node: process.execPath, script, server, folder }))) {
    writeFileSync(join(units, name), text)
  }
  await run('systemctl', ['--user', 'daemon-reload'])
  await run('systemctl', ['--user', 'enable', '--now', 'rootbook-backup-copy.timer'])
  console.log(`Backups will be copied to ${folder}`)
}

async function main(args) {
  const installing = args[0] === 'install'
  const [server, folder = join(homedir(), 'Backups/rootbook')] = installing ? args.slice(1) : args
  // A leading dash would be read as an option by ssh.
  if (!server || server.startsWith('-')) throw new Error('Usage: node copyBackups.js [install] USER@SERVER [FOLDER]')
  if (installing) await install(server, resolve(folder))
  else if (!(await copyRound(overSsh(server), resolve(folder)))) process.exitCode = 1
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main(process.argv.slice(2)).catch((err) => {
    console.error(err.message)
    process.exitCode = 1
  })
}
