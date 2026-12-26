import React, { lazy, Suspense, useMemo } from 'react'
import ToolContextPanel from '../components/ToolContextPanel'
import { TOOL_CATALOG } from '../data/toolRegistry'
import { TOOL_COMPONENTS } from './toolComponents'
import { FLOWS } from '../data/flowMapConfig'
import { getRelatedFlowStages, getRelatedGuides } from '../data/toolContext'

const Tools = lazy(() => import('../pages/Tools'))
const About = lazy(() => import('../pages/About'))
const Skills = lazy(() => import('../pages/Skills'))
const ToolGuides = lazy(() => import('../pages/ToolGuides'))

// The flows a tool belongs to, once each, in the order its stages are first listed.
function relatedFlowsFor(toolTitle) {
  const seen = new Set()
  const flows = []
  for (const { flowKey } of getRelatedFlowStages(toolTitle)) {
    if (seen.has(flowKey) || !FLOWS[flowKey]) continue
    seen.add(flowKey)
    flows.push({ flowKey, label: FLOWS[flowKey].label })
  }
  return flows
}

function ToolView({ title, onOpenGuide, onNewFlowNote }) {
  const relatedFlows = useMemo(() => relatedFlowsFor(title), [title])
  const ToolComponent = TOOL_COMPONENTS[title]
  if (!ToolComponent) {
    return <p className="rb-legacy__missing">This tool is no longer available.</p>
  }
  return (
    <>
      <ToolComponent />
      <ToolContextPanel
        toolTitle={title}
        relatedGuides={getRelatedGuides(title)}
        relatedFlows={relatedFlows}
        onOpenGuide={onOpenGuide}
        onNewFlowNote={onNewFlowNote}
      />
    </>
  )
}

export default function LegacyView({ tab, onOpenTab, onNewFlowNote, onCreateNote }) {
  const onToolClick = (title) => {
    onOpenTab({ kind: 'tool', title })
  }

  const onOpenGuide = (name) => {
    onOpenTab({ kind: 'view', view: 'tool-guides', category: name })
  }

  let content = null
  if (tab.kind === 'tool') {
    content = <ToolView key={tab.title} title={tab.title} onOpenGuide={onOpenGuide} onNewFlowNote={onNewFlowNote} />
  } else if (tab.view === 'tools') {
    content = <Tools key={tab.category ?? ''} tools={TOOL_CATALOG} onToolClick={onToolClick} initialCategory={tab.category ?? null} />
  } else if (tab.view === 'skills') {
    content = <Skills onCreateNote={onCreateNote} />
  } else if (tab.view === 'tool-guides') {
    content = <ToolGuides key={tab.category ?? ''} initialToolName={tab.category ?? null} />
  } else if (tab.view === 'about') {
    content = <About />
  }

  return (
    <div className="rb-legacy">
      <div className="main-content">
        <Suspense fallback={<div className="page-loading" role="status" aria-live="polite">Loading…</div>}>
          {content}
        </Suspense>
      </div>
    </div>
  )
}
