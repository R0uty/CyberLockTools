import React, { useId } from 'react'
import { THEMES, THEME_LABELS, useSystemTheme, useTheme } from './theme.js'

export default function ThemeSwitch() {
  const [choice, setChoice] = useTheme()
  const system = useSystemTheme()
  const noteId = useId()
  return (
    <div className="rb-theme-switch">
      <span className="rb-theme-switch__label">Reading light</span>
      <div className="rb-theme-switch__options" role="group" aria-label="Reading light">
        {THEMES.map((theme) => (
          <button
            key={theme}
            type="button"
            aria-pressed={choice === theme}
            aria-describedby={theme === 'system' && system ? noteId : undefined}
            onClick={() => setChoice(theme)}
          >
            {THEME_LABELS[theme]}
          </button>
        ))}
      </div>
      {/* System and the theme it follows look the same, so say which one that is. */}
      {system && (
        <span className="rb-theme-switch__note" id={noteId}>
          System follows this computer: {THEME_LABELS[system]}.
        </span>
      )}
    </div>
  )
}
