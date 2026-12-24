import React, { useEffect, useId, useRef, useState } from 'react'
import { passphraseProblem } from '../utils/passphrase.js'
import { AUTO_LOCK_CHOICES, changePassphrase, disableLock, findDamaged, newRecoveryKey, prepareLock, removeDamaged, setAutoLock } from '../vault/lockLifecycle.js'
import { announceLockChange, announceLockSettings, notSavedMessage } from '../vault/lockSession.js'
import '../styles/shell/shell.css'
import '../styles/shell/lock.css'

const HINT = 'Use four or more random words. Longer is stronger.'
const WARNING = 'If you lose both your passphrase and your recovery key, every note in this browser is gone for good. Rootbook cannot recover it.'
const SAVED = 'I have saved my recovery key somewhere safe'
const KEY_NOTE = 'This key is shown once. It opens your notes if you forget your passphrase.'
const NOT_TURNED_ON = 'Could not save your changes, so Rootbook did not turn on the lock. Try again.'
const NOT_TURNED_OFF = 'Could not save your changes, so Rootbook did not turn off the lock. Try again.'
const TITLES = { setup: 'Lock notes with a passphrase', manage: 'Lock settings', change: 'Set a new passphrase' }
const FIRST_VIEW = { setup: 'passphrase', manage: 'main', change: 'passphrase' }
const FOCUSABLE = 'input, button, select, textarea, [tabindex]:not([tabindex="-1"])'

// `beforeChange` resolves true (or nothing) to go on, false when saves failed, or
// `{ unsaved: [titles] }` naming closed notes whose text would not save.
async function savesProblem(beforeChange, action, generic) {
  const result = beforeChange ? await beforeChange() : true
  if (result === false) return generic
  if (result?.unsaved?.length) return notSavedMessage(result.unsaved, action)
  return null
}

const count = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`
// Notes in the trash and older versions of notes.
const keptCount = (n) => `${n} trash or history ${n === 1 ? 'entry' : 'entries'}`
// "a", "a and b", "a, b and c"
const listOf = (parts) => (parts.length > 1 ? `${parts.slice(0, -1).join(', ')} and ${parts.at(-1)}` : parts.join(''))

// "2 notes and 1 vault cannot be decrypted.", or null when nothing is damaged.
function damagedLine(damaged) {
  if (!damaged) return null
  const parts = []
  if (damaged.notes.length) parts.push(count(damaged.notes.length, 'note'))
  if (damaged.images.length) parts.push(count(damaged.images.length, 'image'))
  if (damaged.kept.length) parts.push(keptCount(damaged.kept.length))
  if (damaged.vaults.length) parts.push(count(damaged.vaults.length, 'vault'))
  return parts.length ? `${listOf(parts)} cannot be decrypted.` : null
}

const damagedTotal = (damaged) => (damaged ? damaged.notes.length + damaged.images.length + damaged.kept.length + damaged.vaults.length : 0)

function removedStatus({ notes, images, kept, vaults, recovered }) {
  const parts = []
  if (notes) parts.push(count(notes, 'note'))
  if (images) parts.push(count(images, 'image'))
  if (kept) parts.push(keptCount(kept))
  if (vaults) parts.push(count(vaults, 'vault'))
  const lines = []
  if (parts.length) lines.push(`Removed ${listOf(parts)}.`)
  if (recovered) lines.push(`Renamed ${count(recovered, 'vault')} to “Recovered notes”.`)
  return lines.join(' ') || 'Nothing needed removing.'
}

const autoLockLabel = (minutes) => (minutes === 0 ? 'Never' : `${minutes} minutes`)
const autoLockStatus = (minutes) => (minutes === 0 ? 'Auto-lock is off.' : `Auto-lock set to ${minutes} minutes.`)

/**
 * `beforeChange` (Shell's settle-saves) runs before turn on and turn off: once either lands, the
 * store in this tab refuses writes, so pending text must be saved first. Resolving false, or
 * `{ unsaved: [titles] }`, stops.
 *
 * `onHoldLock(held)` is told true while a new recovery key is being made or shown unsaved (the old
 * key already stopped working), and false again after, so Shell holds off locking meanwhile.
 *
 * Turns the vault lock on (`setup`), manages it (`manage`), or sets a new passphrase after a
 * recovery-key unlock (`change`). Passphrases and recovery keys live only in this component's
 * state, are cleared as soon as the step that needed them ends, and go when it unmounts.
 */
export default function LockDialog({ mode, store, onClose, onBackup, reload, onLockInfoChange, onRecordsRemoved, beforeChange, onHoldLock, iterations }) {
  const [view, setView] = useState(FIRST_VIEW[mode] ?? 'main')
  const [current, setCurrent] = useState('')
  const [passphrase, setPassphrase] = useState('')
  const [repeat, setRepeat] = useState('')
  const [recoveryKey, setRecoveryKey] = useState(null)
  const [saved, setSaved] = useState(false)
  const [copied, setCopied] = useState(false)
  // The busy label while work runs, else null. Nothing closes the dialog while busy.
  const [busy, setBusy] = useState(null)
  const [error, setError] = useState(null)
  const [status, setStatus] = useState(null)
  const [autoLock, setAutoLockValue] = useState(null)
  const [unlockedBy, setUnlockedBy] = useState(null)
  // Records that will not decrypt: `{ vaults, notes }`, or null until scanned.
  const [damaged, setDamaged] = useState(null)
  const dialogRef = useRef(null)
  const keyRef = useRef(null)
  // The prepared turn-on: commit can be run again after DATA_CHANGED with the same recovery key.
  const commitRef = useRef(null)
  // Set when the dialog unmounts, so work that finishes later does nothing.
  const cancelledRef = useRef(false)
  const openerRef = useRef(null)
  const headingId = useId()
  const warningId = useId()
  const hintId = useId()
  const keyNoteId = useId()

  useEffect(() => {
    cancelledRef.current = false
    openerRef.current = document.activeElement
    return () => {
      cancelledRef.current = true
      commitRef.current = null
      const opener = openerRef.current
      if (opener?.isConnected) opener.focus()
    }
  }, [])

  // The preferred control of the current step, else its first enabled one.
  const focusStep = () => {
    const root = dialogRef.current
    if (!root) return
    const enabled = (el) => !el.disabled
    const target = [...root.querySelectorAll('[data-autofocus]')].find(enabled) ?? [...root.querySelectorAll(FOCUSABLE)].find(enabled)
    target?.focus()
  }

  // A new step, or the new recovery key replacing its form: move focus into it.
  useEffect(focusStep, [view, recoveryKey])

  // A browser drops focus to the body when the focused button is disabled while busy, or when
  // it unmounts: bring it back once the work ends, so Escape and the Tab trap keep working.
  useEffect(() => {
    if (busy) return
    const root = dialogRef.current
    if (root && !root.contains(document.activeElement)) focusStep()
  }, [busy])

  useEffect(() => {
    if (mode === 'setup' || typeof store?.lockInfo !== 'function') return
    store.lockInfo().then(
      (info) => {
        if (cancelledRef.current || !info) return
        setAutoLockValue(info.autoLockMinutes ?? 0)
        setUnlockedBy(info.unlockedBy ?? null)
      },
      (err) => {
        if (!cancelledRef.current) setError(err?.message || 'Could not read the lock settings.')
      },
    )
  }, [mode, store])

  useEffect(() => {
    if (mode !== 'manage' || !store?.encrypted) return
    findDamaged(store).then(
      (found) => {
        if (!cancelledRef.current) setDamaged(found)
      },
      (err) => {
        if (!cancelledRef.current) setError(err?.message || 'Could not check for damaged notes.')
      },
    )
  }, [mode, store])

  const clearSecrets = () => {
    setCurrent('')
    setPassphrase('')
    setRepeat('')
  }

  const clearKey = () => {
    setRecoveryKey(null)
    setSaved(false)
    setCopied(false)
  }

  const fail = (message) => {
    clearSecrets()
    setError(message)
  }

  // A new recovery key has already replaced the old one, so it cannot be dismissed unsaved.
  const keyUnsaved = mode === 'manage' && view === 'recovery' && Boolean(recoveryKey) && !saved
  const holdLock = mode === 'manage' && view === 'recovery' && (Boolean(busy) || keyUnsaved)

  const onHoldLockRef = useRef(onHoldLock)
  useEffect(() => {
    onHoldLockRef.current = onHoldLock
  })
  useEffect(() => {
    if (!holdLock) return undefined
    onHoldLockRef.current?.(true)
    return () => onHoldLockRef.current?.(false)
  }, [holdLock])

  const close = () => {
    if (busy || keyUnsaved) return
    clearSecrets()
    clearKey()
    onClose()
  }

  const goTo = (next) => {
    clearSecrets()
    clearKey()
    setError(null)
    setStatus(null)
    setView(next)
  }

  // Runs one lifecycle step; errors show their own message and are never swallowed.
  const attempt = async (label, work) => {
    if (busy) return
    setError(null)
    setStatus(null)
    setBusy(label)
    try {
      await work()
    } catch (err) {
      if (!cancelledRef.current) fail(err?.message || 'Something went wrong.')
    } finally {
      if (!cancelledRef.current) setBusy(null)
    }
  }

  const onKeyDown = (event) => {
    if (event.key === 'Escape') {
      event.preventDefault()
      event.stopPropagation()
      close()
    } else if (event.key === 'Tab') {
      const items = [...dialogRef.current.querySelectorAll(FOCUSABLE)].filter((el) => !el.disabled)
      if (items.length === 0) return
      const first = items[0]
      const last = items[items.length - 1]
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault()
        last.focus()
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault()
        first.focus()
      }
    }
  }

  const copyKey = async () => {
    const text = recoveryKey
    if (!text) return
    try {
      if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(text)
        if (!cancelledRef.current) setCopied(true)
        return
      }
    } catch {
      // Fall through to selecting the text, so the user can copy it by hand.
    }
    keyRef.current?.focus()
    keyRef.current?.select()
  }

  // Setup, step 1: the slow key derivation runs before anything is written.
  const prepare = (event) => {
    event.preventDefault()
    const problem = passphraseProblem(passphrase, repeat)
    if (problem) return fail(problem)
    return attempt('Preparing…', async () => {
      const prepared = await prepareLock(store, passphrase, { iterations })
      if (cancelledRef.current) return
      commitRef.current = prepared.commit
      clearSecrets()
      setSaved(false)
      setCopied(false)
      setRecoveryKey(prepared.recoveryKey)
      setView('recovery')
    })
  }

  // Setup, step 2: encrypt everything. A failed commit changed nothing and can be retried.
  const turnOn = (event) => {
    event.preventDefault()
    if (!saved || !commitRef.current) return
    return attempt('Encrypting your notes…', async () => {
      const problem = await savesProblem(beforeChange, 'turn on the lock', NOT_TURNED_ON)
      if (problem) {
        if (!cancelledRef.current) setError(problem)
        return
      }
      await commitRef.current()
      commitRef.current = null
      announceLockChange()
      reload()
      if (!cancelledRef.current) {
        clearKey()
        setView('reloading')
      }
    })
  }

  const needsCurrent = mode !== 'change' && unlockedBy !== 'recovery'

  const submitPassphrase = (event) => {
    event.preventDefault()
    const problem = passphraseProblem(passphrase, repeat)
    if (problem) return fail(problem)
    return attempt('Changing…', async () => {
      await changePassphrase(store, { current: needsCurrent ? current : undefined, next: passphrase })
      announceLockSettings()
      if (cancelledRef.current) return
      clearSecrets()
      setView(mode === 'change' ? 'done' : 'main')
      setStatus('Passphrase changed.')
    })
  }

  const makeRecoveryKey = (event) => {
    event.preventDefault()
    return attempt('Making a new key…', async () => {
      const key = await newRecoveryKey(store, needsCurrent ? current : undefined)
      announceLockSettings()
      if (cancelledRef.current) return
      clearSecrets()
      setSaved(false)
      setCopied(false)
      setRecoveryKey(key)
    })
  }

  const turnOff = (event) => {
    event.preventDefault()
    return attempt('Decrypting your notes…', async () => {
      const problem = await savesProblem(beforeChange, 'turn off the lock', NOT_TURNED_OFF)
      if (problem) {
        if (!cancelledRef.current) fail(problem)
        return
      }
      await disableLock(store, passphrase)
      announceLockChange()
      reload()
      if (!cancelledRef.current) {
        clearSecrets()
        setView('reloading')
      }
    })
  }

  const removeBroken = () => attempt('Removing…', async () => {
    const result = await removeDamaged(store)
    const left = await findDamaged(store)
    onRecordsRemoved?.()
    if (cancelledRef.current) return
    setDamaged(left)
    setView('main')
    setStatus(removedStatus(result))
  })

  const changeAutoLock = (event) => {
    const minutes = Number(event.target.value)
    return attempt('Saving…', async () => {
      await setAutoLock(store, minutes)
      announceLockSettings()
      onLockInfoChange?.(minutes)
      if (cancelledRef.current) return
      setAutoLockValue(minutes)
      setStatus(autoLockStatus(minutes))
    })
  }

  const field = (label, value, setValue, { autoComplete = 'new-password', describedBy, autofocus = false } = {}) => (
    <label className="rb-lock-dialog__field">
      <span>{label}</span>
      <input
        type="password"
        value={value}
        onChange={(event) => setValue(event.target.value)}
        autoComplete={autoComplete}
        aria-describedby={describedBy}
        data-autofocus={autofocus ? '' : undefined}
        disabled={Boolean(busy)}
      />
    </label>
  )

  const newPassphraseFields = (labels, { autofocus }) => (
    <>
      {field(labels[0], passphrase, setPassphrase, { describedBy: hintId, autofocus })}
      <p className="rb-lock-dialog__hint" id={hintId}>{HINT}</p>
      {field(labels[1], repeat, setRepeat)}
    </>
  )

  const keyPanel = (
    <>
      <label className="rb-lock-dialog__field">
        <span>Recovery key</span>
        <input
          className="rb-lock-dialog__key"
          type="text"
          readOnly
          value={recoveryKey ?? ''}
          ref={keyRef}
          aria-describedby={keyNoteId}
          spellCheck={false}
          autoComplete="off"
        />
      </label>
      <p className="rb-lock-dialog__hint" id={keyNoteId}>{KEY_NOTE}</p>
      <div className="rb-lock-dialog__actions">
        <button type="button" className="rb-button" onClick={copyKey} data-autofocus="">Copy</button>
        {copied && <span className="rb-lock-dialog__status" role="status">Copied.</span>}
      </div>
      <label className="rb-lock-dialog__check">
        <input type="checkbox" checked={saved} onChange={(event) => setSaved(event.target.checked)} disabled={Boolean(busy)} />
        <span>{SAVED}</span>
      </label>
    </>
  )

  const errorLine = error && <p className="rb-error rb-lock-dialog__error" role="alert">{error}</p>
  const statusLine = status && <p className="rb-lock-dialog__status" role="status">{status}</p>
  const back = (
    <button type="button" className="rb-button" onClick={() => goTo('main')} disabled={Boolean(busy)}>Back</button>
  )
  const cancel = (
    <button type="button" className="rb-button" onClick={close} disabled={Boolean(busy)}>Cancel</button>
  )

  let body
  if (view === 'reloading') {
    body = <p className="rb-lock-dialog__status" role="status">Reloading…</p>
  } else if (mode === 'setup' && view === 'passphrase') {
    body = (
      <form className="rb-lock-dialog__form" onSubmit={prepare}>
        <p className="rb-lock-dialog__intro">The lock encrypts every vault, note and image in this browser. You unlock Rootbook with your passphrase each time you open it.</p>
        <p className="rb-lock-dialog__warning" id={warningId}>{WARNING}</p>
        {onBackup && (
          <div className="rb-lock-dialog__actions">
            <button type="button" className="rb-button" onClick={() => !busy && onBackup()} disabled={Boolean(busy)}>Back up vault first</button>
          </div>
        )}
        {field('Passphrase', passphrase, setPassphrase, { describedBy: `${hintId} ${warningId}`, autofocus: true })}
        <p className="rb-lock-dialog__hint" id={hintId}>{HINT}</p>
        {field('Repeat passphrase', repeat, setRepeat)}
        {errorLine}
        <div className="rb-lock-dialog__actions">
          <button type="submit" className="rb-button rb-lock-dialog__primary" disabled={Boolean(busy)}>{busy ?? 'Continue'}</button>
          {cancel}
        </div>
      </form>
    )
  } else if (mode === 'setup' && view === 'recovery') {
    body = (
      <form className="rb-lock-dialog__form" onSubmit={turnOn}>
        <p className="rb-lock-dialog__intro">Save this recovery key somewhere safe, away from this computer: a password manager or a printed page.</p>
        {keyPanel}
        {errorLine}
        <div className="rb-lock-dialog__actions">
          <button type="submit" className="rb-button rb-lock-dialog__primary" disabled={!saved || Boolean(busy)}>{busy ?? 'Turn on lock'}</button>
          {cancel}
        </div>
      </form>
    )
  } else if (view === 'done') {
    body = (
      <>
        {statusLine}
        <div className="rb-lock-dialog__actions">
          <button type="button" className="rb-button" onClick={close}>Close</button>
        </div>
      </>
    )
  } else if (view === 'passphrase') {
    const changing = mode === 'change'
    body = (
      <form className="rb-lock-dialog__form" onSubmit={submitPassphrase}>
        {changing && <p className="rb-lock-dialog__intro">You unlocked with your recovery key. Choose a new passphrase to use from now on.</p>}
        {needsCurrent && field('Current passphrase', current, setCurrent, { autoComplete: 'current-password', autofocus: true })}
        {newPassphraseFields(['New passphrase', 'Repeat new passphrase'], { autofocus: !needsCurrent })}
        {errorLine}
        <div className="rb-lock-dialog__actions">
          <button type="submit" className="rb-button rb-lock-dialog__primary" disabled={Boolean(busy)}>
            {busy ?? (changing ? 'Set passphrase' : 'Change passphrase')}
          </button>
          {changing ? cancel : back}
        </div>
      </form>
    )
  } else if (view === 'recovery') {
    body = recoveryKey ? (
      <div className="rb-lock-dialog__form">
        <p className="rb-lock-dialog__intro">Your old recovery key no longer works. Save this one somewhere safe.</p>
        {keyPanel}
        <div className="rb-lock-dialog__actions">
          <button type="button" className="rb-button rb-lock-dialog__primary" onClick={close} disabled={!saved}>Done</button>
        </div>
      </div>
    ) : (
      <form className="rb-lock-dialog__form" onSubmit={makeRecoveryKey}>
        <p className="rb-lock-dialog__intro">A new recovery key replaces the old one, which stops working.</p>
        {needsCurrent && field('Current passphrase', current, setCurrent, { autoComplete: 'current-password', autofocus: true })}
        {errorLine}
        <div className="rb-lock-dialog__actions">
          <button type="submit" className="rb-button rb-lock-dialog__primary" disabled={Boolean(busy)}>{busy ?? 'Make new recovery key'}</button>
          {back}
        </div>
      </form>
    )
  } else if (view === 'damaged') {
    body = (
      <div className="rb-lock-dialog__form">
        <p className="rb-lock-dialog__intro">{damagedLine(damaged)} Rootbook cannot read {damagedTotal(damaged) === 1 ? 'it' : 'them'} with this lock, so what {damagedTotal(damaged) === 1 ? 'it holds is' : 'they hold is'} already lost.</p>
        <p className="rb-lock-dialog__intro">
          Removing {damagedTotal(damaged) === 1 ? 'it' : 'them'} lets you turn the lock off.
          {damaged?.vaults.length > 0 && ' A vault whose name cannot be read but still holds readable notes is renamed “Recovered notes” and keeps them.'}
          {' '}This cannot be undone.
        </p>
        {errorLine}
        <div className="rb-lock-dialog__actions">
          <button type="button" className="rb-button rb-lock-dialog__primary" onClick={removeBroken} disabled={Boolean(busy)}>{busy ?? 'Remove'}</button>
          <button type="button" className="rb-button" onClick={() => goTo('main')} disabled={Boolean(busy)}>Back</button>
        </div>
      </div>
    )
  } else if (view === 'off') {
    body = (
      <form className="rb-lock-dialog__form" onSubmit={turnOff}>
        <p className="rb-lock-dialog__intro">Turning the lock off decrypts every note and image in this browser and stores them unencrypted again.</p>
        {field('Passphrase', passphrase, setPassphrase, { autoComplete: 'current-password', autofocus: true })}
        {errorLine}
        <div className="rb-lock-dialog__actions">
          <button type="submit" className="rb-button rb-lock-dialog__primary" disabled={Boolean(busy)}>{busy ?? 'Turn off lock'}</button>
          {back}
        </div>
      </form>
    )
  } else {
    body = (
      <div className="rb-lock-dialog__form">
        <p className="rb-lock-dialog__intro">Your notes in this browser are encrypted at rest.</p>
        <div className="rb-lock-dialog__actions">
          {/* Wait for lockInfo(): after a recovery unlock these ask for no current passphrase. */}
          <button type="button" className="rb-button" onClick={() => goTo('passphrase')} disabled={autoLock === null || Boolean(busy)}>Change passphrase</button>
          <button type="button" className="rb-button" onClick={() => goTo('recovery')} disabled={autoLock === null || Boolean(busy)}>New recovery key</button>
        </div>
        <label className="rb-lock-dialog__field">
          <span>Auto-lock</span>
          <select value={autoLock ?? ''} onChange={changeAutoLock} disabled={autoLock === null || Boolean(busy)}>
            {autoLock === null && <option value="">Loading…</option>}
            {AUTO_LOCK_CHOICES.map((minutes) => (
              <option key={minutes} value={String(minutes)}>{autoLockLabel(minutes)}</option>
            ))}
          </select>
        </label>
        {damagedLine(damaged) && (
          <div className="rb-lock-dialog__damaged">
            <p className="rb-lock-dialog__warning">{damagedLine(damaged)}</p>
            <button type="button" className="rb-button" onClick={() => goTo('damaged')} disabled={Boolean(busy)}>Clear damaged records</button>
          </div>
        )}
        {statusLine}
        {errorLine}
        <div className="rb-lock-dialog__actions">
          <button type="button" className="rb-button" onClick={() => goTo('off')} disabled={Boolean(busy)}>Turn off lock</button>
          <button type="button" className="rb-button" onClick={close} disabled={Boolean(busy)}>Close</button>
        </div>
      </div>
    )
  }

  return (
    <div
      className="rb-lock-dialog__backdrop"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) close()
      }}
    >
      <div
        className="rb-lock-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby={headingId}
        ref={dialogRef}
        onKeyDown={onKeyDown}
      >
        <h2 className="rb-lock-dialog__title" id={headingId}>{TITLES[mode] ?? TITLES.manage}</h2>
        {body}
      </div>
    </div>
  )
}
