import React, { useEffect, useId, useRef } from 'react'
import '../styles/shell/shell.css'
import '../styles/shell/backup.css'

const FOCUSABLE = 'input, button, select, textarea, summary, [tabindex]:not([tabindex="-1"])'

// A modal plate: keeps Tab inside, closes on Escape or a click beside it, and gives focus back.
export default function Dialog({ title, className = '', onClose, children }) {
  const dialogRef = useRef(null)
  const headingId = useId()

  useEffect(() => {
    const opener = document.activeElement
    dialogRef.current.focus()
    return () => {
      if (opener?.isConnected) opener.focus()
    }
  }, [])

  const onKeyDown = (event) => {
    if (event.key === 'Escape') {
      event.preventDefault()
      event.stopPropagation()
      onClose()
    } else if (event.key === 'Tab') {
      const items = [...dialogRef.current.querySelectorAll(FOCUSABLE)].filter((el) => !el.disabled)
      const at = items.indexOf(document.activeElement)
      if (items.length === 0 || (event.shiftKey ? at <= 0 : at === items.length - 1)) {
        event.preventDefault()
        items.at(event.shiftKey ? -1 : 0)?.focus()
      }
    }
  }

  return (
    <div
      className="rb-backup__backdrop"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose()
      }}
    >
      <div
        className={`rb-backup ${className}`}
        role="dialog"
        aria-modal="true"
        aria-labelledby={headingId}
        tabIndex={-1}
        ref={dialogRef}
        onKeyDown={onKeyDown}
      >
        <h2 className="rb-backup__title" id={headingId}>{title}</h2>
        {children}
      </div>
    </div>
  )
}
