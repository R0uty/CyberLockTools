import React, { useEffect, useId, useMemo, useRef, useState } from 'react'
import { rankCommands } from './palette.js'

function PaletteDialog({ commands, onRun, onClose }) {
  const [query, setQuery] = useState('')
  const [active, setActive] = useState(0)
  const listRef = useRef(null)
  const listId = useId()
  const optionId = (index) => `${listId}-option-${index}`

  const results = useMemo(() => rankCommands(commands, query), [commands, query])
  const current = Math.min(active, results.length - 1)

  useEffect(() => {
    const option = listRef.current?.querySelector('[aria-selected="true"]')
    option?.scrollIntoView?.({ block: 'nearest' })
  }, [current])

  const onKeyDown = (event) => {
    if (event.key === 'ArrowDown') {
      event.preventDefault()
      if (results.length) setActive((current + 1) % results.length)
    } else if (event.key === 'ArrowUp') {
      event.preventDefault()
      if (results.length) setActive((current - 1 + results.length) % results.length)
    } else if (event.key === 'Enter') {
      event.preventDefault()
      if (results[current]) onRun(results[current])
    } else if (event.key === 'Tab') {
      // The field is the only stop in here: Tab would land on the page behind.
      event.preventDefault()
    } else if (event.key === 'Escape') {
      event.preventDefault()
      onClose()
    }
  }

  return (
    <div
      className="rb-palette__backdrop"
      data-testid="rb-palette-backdrop"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose()
      }}
    >
      <div className="rb-palette" role="dialog" aria-modal="true" aria-label="Command palette">
        <input
          className="rb-palette__input"
          role="combobox"
          aria-label="Search commands"
          aria-expanded="true"
          aria-controls={listId}
          aria-autocomplete="list"
          aria-activedescendant={results.length ? optionId(current) : undefined}
          placeholder="Open a note or tool, insert a block…"
          value={query}
          onChange={(event) => {
            setQuery(event.target.value)
            setActive(0)
          }}
          onKeyDown={onKeyDown}
          autoFocus
          spellCheck={false}
          autoComplete="off"
        />
        <ul className="rb-palette__list" id={listId} role="listbox" aria-label="Commands" ref={listRef}>
          {results.map((command, index) => (
            <li
              key={command.id}
              id={optionId(index)}
              className={`rb-palette__option${index === current ? ' is-active' : ''}`}
              role="option"
              aria-selected={index === current}
              onMouseDown={(event) => event.preventDefault()}
              onMouseMove={() => {
                if (index !== current) setActive(index)
              }}
              onClick={() => onRun(command)}
            >
              <span className="rb-palette__label">{command.label}</span>
              <span className="rb-palette__group">{command.group}</span>
            </li>
          ))}
        </ul>
        {!query.trim() && results.length < commands.length && <div className="rb-palette__more">Type to find the rest</div>}
        {results.length === 0 && <div className="rb-palette__empty">No matching commands</div>}
      </div>
    </div>
  )
}

export default function CommandPalette({ open, commands, onRun, onClose }) {
  if (!open) return null
  return <PaletteDialog commands={commands} onRun={onRun} onClose={onClose} />
}
