import { useState, useMemo } from 'react'
import { useSEO } from '../hooks/useSEO'
import PageHeader from '../components/PageHeader'
import { copyText } from '../utils/clipboard'
import { DIFFICULTIES, SKILLS, SKILL_CATEGORIES } from '../data/skills'
import { skillNote } from '../flows/skillNote'
import { AuthorizedUse, PayloadWarning } from '../components/PayloadNotices'
import '../styles/pages/Skills.css'

function difficultyClass(d) {
  return `skills-badge skills-badge--${d}`
}

function SkillCard({ skill, copied, onCopy, onAddToNote }) {
  return (
    <article className="skills-card">
      <div className="skills-card-labels">
        <span className="skills-cat-badge">{SKILL_CATEGORIES[skill.category]}</span>
        <span className={difficultyClass(skill.difficulty)}>{skill.difficulty}</span>
      </div>
      <h3 className="skills-card-name">{skill.name}</h3>
      <p className="skills-card-desc">{skill.description}</p>
      <PayloadWarning text={skill.warning} />
      <ol className="skills-steps">
        {skill.steps.map((step) => <li key={step}>{step}</li>)}
      </ol>
      <div className="skills-tags">
        {skill.tags.map(tag => (
          <span key={tag} className="skills-tag">{tag}</span>
        ))}
      </div>
      <div className="skills-card-actions">
        {onAddToNote && (
          <button type="button" className="skills-copy-btn" aria-label={`New note from ${skill.name}`} onClick={() => onAddToNote(skillNote(skill))}>
            New note
          </button>
        )}
        <button type="button" className="skills-copy-btn" aria-label={`Copy ${skill.name} as JSON`} onClick={() => onCopy(skill)}>
          {copied ? 'Copied' : 'Copy as JSON'}
        </button>
      </div>
    </article>
  )
}

export default function Skills({ onCreateNote }) {
  useSEO({
    title: 'Skills',
    description: 'Step-by-step checklists for security testing, with warnings where a step can cause harm.',
  })

  const [activeCategory, setActiveCategory] = useState('all')
  const [activeDifficulty, setActiveDifficulty] = useState('all')
  const [copied, setCopied] = useState(null)

  const filtered = useMemo(() => {
    return SKILLS.filter(s => {
      const catOk = activeCategory === 'all' || s.category === activeCategory
      const diffOk = activeDifficulty === 'all' || s.difficulty === activeDifficulty
      return catOk && diffOk
    })
  }, [activeCategory, activeDifficulty])

  const copySkill = (skill) => {
    const json = JSON.stringify(skill, null, 2)
    copyText(json, { showSuccess: false }).then((copied) => {
      if (!copied) return
      setCopied(skill.id)
      setTimeout(() => setCopied(null), 1800)
    })
  }

  const copyAll = () => {
    const json = JSON.stringify(filtered, null, 2)
    copyText(json, { showSuccess: false }).then((copied) => {
      if (!copied) return
      setCopied('all')
      setTimeout(() => setCopied(null), 1800)
    })
  }

  return (
    <div className="tool-page skills-page">
      <PageHeader
        kicker="Skill library"
        title="Skills"
        subtitle="Step-by-step checklists for security testing. Start a note from one to tick off the steps, or copy it as JSON for an AI assistant."
        pills={[
          { label: 'Skills', value: String(SKILLS.length) },
          { label: 'Categories', value: String(Object.keys(SKILL_CATEGORIES).length) },
        ]}
      />

      <AuthorizedUse />

      <div className="skills-controls">
        <div className="skills-filter-group">
          <span className="skills-filter-label">Category</span>
          <div className="skills-filter-pills">
            <button
              className={activeCategory === 'all' ? 'skills-filter-pill active' : 'skills-filter-pill'}
              onClick={() => setActiveCategory('all')}
            >
              All
            </button>
            {Object.entries(SKILL_CATEGORIES).map(([key, label]) => (
              <button
                key={key}
                className={activeCategory === key ? 'skills-filter-pill active' : 'skills-filter-pill'}
                onClick={() => setActiveCategory(key)}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        <div className="skills-filter-group">
          <span className="skills-filter-label">Difficulty</span>
          <div className="skills-filter-pills">
            <button
              className={activeDifficulty === 'all' ? 'skills-filter-pill active' : 'skills-filter-pill'}
              onClick={() => setActiveDifficulty('all')}
            >
              All
            </button>
            {DIFFICULTIES.map(d => (
              <button
                key={d}
                className={activeDifficulty === d ? 'skills-filter-pill active' : 'skills-filter-pill'}
                onClick={() => setActiveDifficulty(d)}
              >
                {d}
              </button>
            ))}
          </div>
        </div>

        <div className="skills-controls-actions">
          <span className="skills-result-count">{filtered.length} skill{filtered.length !== 1 ? 's' : ''}</span>
          <button className="skills-export-btn" onClick={copyAll}>
            {copied === 'all' ? 'Copied' : `Copy ${filtered.length} as JSON`}
          </button>
        </div>
      </div>

      <div className="skills-grid">
        {filtered.map(skill => (
          <SkillCard
            key={skill.id}
            skill={skill}
            copied={copied === skill.id}
            onCopy={copySkill}
            onAddToNote={onCreateNote}
          />
        ))}
        {filtered.length === 0 && (
          <p className="skills-empty">No skills match the current filters.</p>
        )}
      </div>
    </div>
  )
}
