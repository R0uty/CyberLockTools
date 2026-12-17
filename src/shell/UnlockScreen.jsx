import React, { useEffect, useId, useRef, useState } from 'react'
import '../styles/shell/tokens.css'
import '../styles/shell/lock.css'

// Shown before any vault is read when the vault lock is on. The typed secret lives only in this
// component's state and is cleared once the unlock succeeds.
export default function UnlockScreen({ handle, onUnlocked }) {
  const [method, setMethod] = useState('passphrase')
  const [text, setText] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(null)
  const fieldRef = useRef(null)
  const headingId = useId()
  const errorId = useId()
  const recovery = method === 'recovery'

  useEffect(() => {
    fieldRef.current?.focus()
  }, [method])

  // After a failed try the field is enabled again in the same render as the error.
  useEffect(() => {
    if (!error || !fieldRef.current) return
    fieldRef.current.focus()
    fieldRef.current.select()
  }, [error])

  const switchMethod = () => {
    setMethod(recovery ? 'passphrase' : 'recovery')
    setText('')
    setError(null)
  }

  const submit = async (event) => {
    event.preventDefault()
    if (busy) return
    setBusy(true)
    setError(null)
    let store
    try {
      store = await handle.unlock(text, method)
    } catch (err) {
      setBusy(false)
      setError(err?.message || 'Could not unlock.')
      return
    }
    setText('')
    onUnlocked(store)
  }

  return (
    <main className="rb-lock">
      <form className="rb-lock__plate" aria-labelledby={headingId} onSubmit={submit}>
        <h1 className="rb-lock__title" id={headingId}>Rootbook is locked</h1>
        <label className="rb-lock__field">
          <span>{recovery ? 'Recovery key' : 'Passphrase'}</span>
          <input
            key={method}
            ref={fieldRef}
            type={recovery ? 'text' : 'password'}
            autoComplete={recovery ? 'off' : 'current-password'}
            spellCheck={false}
            autoCapitalize="off"
            value={text}
            onChange={(event) => setText(event.target.value)}
            disabled={busy}
            aria-invalid={error ? true : undefined}
            aria-describedby={error ? errorId : undefined}
          />
        </label>
        {error && <p className="rb-lock__error" id={errorId} role="alert">{error}</p>}
        <div className="rb-lock__actions">
          <button type="submit" className="rb-lock__button rb-lock__button--primary" disabled={busy}>
            {busy ? 'Unlocking…' : 'Unlock'}
          </button>
          <button type="button" className="rb-lock__button" onClick={switchMethod} disabled={busy}>
            {recovery ? 'Use passphrase instead' : 'Use recovery key instead'}
          </button>
        </div>
      </form>
    </main>
  )
}
