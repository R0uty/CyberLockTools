import React, { useEffect, useId, useRef, useState } from 'react'
import '../styles/shell/tokens.css'
import '../styles/shell/lock.css'

// The password form for the home server. The password lives only in this component's state.
export function ServerPasswordForm({ store, onSignedIn, inDialog = false, children }) {
  const classes = inDialog ? IN_DIALOG : PLATE
  const [password, setPassword] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(null)
  const fieldRef = useRef(null)
  const errorId = useId()

  useEffect(() => {
    if (!busy) fieldRef.current?.focus()
    if (error) fieldRef.current?.select()
  }, [busy, error])

  const submit = async (event) => {
    event.preventDefault()
    if (busy) return
    setBusy(true)
    setError(null)
    try {
      await store.signIn(password)
    } catch (err) {
      setBusy(false)
      setError(err?.code === 'OFFLINE' ? 'The home server cannot be reached.' : err?.message || 'Could not sign in.')
      return
    }
    setPassword('')
    onSignedIn()
  }

  return (
    <form className={classes.form} onSubmit={submit}>
      <label className={classes.field}>
        <span>Password</span>
        <input
          ref={fieldRef}
          type="password"
          autoComplete="current-password"
          value={password}
          onChange={(event) => setPassword(event.target.value)}
          disabled={busy}
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? errorId : undefined}
        />
      </label>
      {error && <p className={classes.error} id={errorId} role="alert">{error}</p>}
      <div className={classes.actions}>
        <button type="submit" className={classes.primary} disabled={busy || !password}>{busy ? 'Signing in…' : 'Sign in'}</button>
        {children}
      </div>
    </form>
  )
}

const PLATE = {
  form: 'rb-lock__form', field: 'rb-lock__field', error: 'rb-lock__error', actions: 'rb-lock__actions', primary: 'rb-lock__button rb-lock__button--primary',
}
const IN_DIALOG = {
  form: 'rb-backup__form', field: 'rb-backup__field', error: 'rb-error rb-backup__error', actions: 'rb-backup__actions', primary: 'rb-button rb-backup__submit',
}

/** Shown before the shell when this browser keeps its notes on the server but is signed out. */
export default function ServerSignIn({ store, onSignedIn, onUseBrowser }) {
  return (
    <main className="rb-lock">
      <div className="rb-lock__plate">
        <h1 className="rb-lock__title">Sign in to your home server</h1>
        <ServerPasswordForm store={store} onSignedIn={onSignedIn}>
          <button type="button" className="rb-lock__button" onClick={onUseBrowser}>Use the notes in this browser</button>
        </ServerPasswordForm>
      </div>
    </main>
  )
}
