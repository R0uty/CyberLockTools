import { useId } from 'react'
import '../styles/pages/PayloadNotices.css'

// Always on the page, above the payloads: it cannot be clicked away.
export function AuthorizedUse({ children }) {
  return (
    <aside className="payload-authorized" role="note" aria-label="Authorized use only">
      <strong>Authorized use only.</strong> Test only systems you own or have written permission to test, and stay inside the agreed scope.
      {children ? <> {children}</> : null}
    </aside>
  )
}

// What a payload can break or expose, next to the payload itself. Never part of the copied text.
export function PayloadWarning({ text }) {
  if (!text) return null
  return (
    <p className="payload-warning" role="note">
      <strong>Warning:</strong> {text}
    </p>
  )
}

// Marks a risky payload in a list, before it is opened.
export function RiskMark({ show }) {
  return show ? <span className="payload-risk">Risky</span> : null
}

export function CallbackHostField({ value, onChange }) {
  const id = useId()
  return (
    <div className="payload-callback">
      <label htmlFor={id}>Your callback address</label>
      <input
        id={id}
        type="text"
        className="input"
        value={value}
        onChange={(event) => onChange(event.target.value)}
        placeholder="An address you control"
        spellCheck={false}
        aria-describedby={`${id}-hint`}
      />
      <p id={`${id}-hint`}>
        Payloads that call back go here, for example to your own server, Burp Collaborator or interactsh.
        Left empty, they show {'{CALLBACK_HOST}'} and point nowhere.
      </p>
    </div>
  )
}
