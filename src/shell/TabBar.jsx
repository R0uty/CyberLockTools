import React from 'react'
import { tabKey } from './workspace.js'

export default function TabBar({ tabs, activeKey, titles, onActivate, onClose }) {
  return (
    <div className="rb-tabs" role="tablist" aria-label="Open tabs">
      {tabs.map((tab) => {
        const key = tabKey(tab)
        const title = titles[key] ?? key
        const selected = key === activeKey
        const closeOnMiddle = (event) => {
          if (event.button === 1) {
            event.preventDefault()
            onClose(key)
          }
        }
        return (
          <div key={key} className={`rb-tabs__item${selected ? ' is-active' : ''}`} onAuxClick={closeOnMiddle}>
            <button
              type="button"
              role="tab"
              className="rb-tabs__tab"
              aria-selected={selected}
              title={title}
              onClick={() => onActivate(key)}
            >
              {title}
            </button>
            <button
              type="button"
              className="rb-tabs__close"
              aria-label={`Close ${title}`}
              onClick={() => onClose(key)}
            >
              ×
            </button>
          </div>
        )
      })}
    </div>
  )
}
