import React from 'react'
import { THEMES, THEME_LABELS, useTheme } from './theme.js'

export default function ThemeSwitch() {
  const [choice, setChoice] = useTheme()
  return (
    <div className="rb-theme-switch">
      <span className="rb-theme-switch__label">Reading light</span>
      <div className="rb-theme-switch__options" role="group" aria-label="Reading light">
        {THEMES.map((theme) => (
          <button key={theme} type="button" aria-pressed={choice === theme} onClick={() => setChoice(theme)}>
            {THEME_LABELS[theme]}
          </button>
        ))}
      </div>
    </div>
  )
}
