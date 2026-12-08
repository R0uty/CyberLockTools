import React, { lazy, Suspense, useMemo } from 'react'
import ToolContextPanel from '../components/ToolContextPanel'
import { TOOL_CATALOG, buildToolComponentsFromModules } from '../data/toolRegistry'
import { getRelatedFlowStages, getRelatedGuides } from '../data/toolContext'
import {
  STORAGE_OUTCOME_PROFILE_KEY,
  STORAGE_TOOL_FLOW_ORIGIN_KEY
} from '../data/flowMapConfig'
import { restoreWorkspaceCaseSession } from '../utils/labWorkspace'
import { writeFlowMapRouteState } from '../utils/flowMapSession'
import { readSessionValue, writeSessionValue } from '../utils/sessionStorage'

const TOOL_MODULE_LOADERS = import.meta.glob('../tools/*.jsx')
const TOOL_COMPONENTS = buildToolComponentsFromModules(TOOL_MODULE_LOADERS, (moduleLoader) => lazy(moduleLoader))

const Tools = lazy(() => import('../pages/Tools'))
const FlowMap = lazy(() => import('../pages/FlowMap'))
const LabNotes = lazy(() => import('../pages/LabNotes'))
const About = lazy(() => import('../pages/About'))
const Skills = lazy(() => import('../pages/Skills'))
const ToolGuides = lazy(() => import('../pages/ToolGuides'))

function readJsonValue(key) {
  try {
    const raw = readSessionValue(key, '')
    return raw ? JSON.parse(raw) : null
  } catch {
    return null
  }
}

function readFlowOriginContext(toolTitle) {
  const origin = readJsonValue(STORAGE_TOOL_FLOW_ORIGIN_KEY)
  if (!origin || typeof origin !== 'object') return null
  if (origin.toolTitle && origin.toolTitle !== toolTitle) return null

  const flowKey = typeof origin.flowKey === 'string' ? origin.flowKey : ''
  const stageId = typeof origin.stageId === 'string' ? origin.stageId : ''
  if (!flowKey || !stageId) return null

  let recommendedFlowKey = typeof origin.recommendedFlowKey === 'string' ? origin.recommendedFlowKey : ''
  let recommendedStageId = typeof origin.recommendedStageId === 'string' ? origin.recommendedStageId : ''

  if (!recommendedFlowKey || !recommendedStageId) {
    const outcomeProfile = readJsonValue(STORAGE_OUTCOME_PROFILE_KEY)
    const firstRecommendation = outcomeProfile?.recommendedNextFlows?.[0]
    if (firstRecommendation?.flowKey) {
      recommendedFlowKey = firstRecommendation.flowKey
      recommendedStageId = typeof firstRecommendation.stageId === 'string'
        ? firstRecommendation.stageId
        : stageId
    }
  }

  return {
    flowKey,
    stageId,
    recommendedFlowKey,
    recommendedStageId,
    recommendationReason: typeof origin.recommendationReason === 'string' ? origin.recommendationReason : ''
  }
}

function ToolView({ title, onOpenGuide, onOpenFlowStage }) {
  const flowOriginContext = useMemo(() => readFlowOriginContext(title), [title])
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
        relatedFlowStages={getRelatedFlowStages(title)}
        flowOriginContext={flowOriginContext}
        onOpenGuide={onOpenGuide}
        onOpenFlowStage={onOpenFlowStage}
      />
    </>
  )
}

export default function LegacyView({ tab, onOpenTab }) {
  const onToolClick = (title, flowOrigin = null) => {
    if (flowOrigin && typeof flowOrigin === 'object') {
      writeSessionValue(STORAGE_TOOL_FLOW_ORIGIN_KEY, JSON.stringify({
        ...flowOrigin,
        toolTitle: title,
        timestamp: new Date().toISOString()
      }))
    } else {
      writeSessionValue(STORAGE_TOOL_FLOW_ORIGIN_KEY, '')
    }
    onOpenTab({ kind: 'tool', title })
  }

  const onOpenGuide = (name) => {
    onOpenTab({ kind: 'view', view: 'tool-guides', category: name })
  }

  const onOpenFlowStage = (flowKey, stageId) => {
    writeFlowMapRouteState({ flowKey, stageId })
    onOpenTab({ kind: 'view', view: 'flow-map' })
  }

  const onOpenWorkspaceCase = (caseFile) => {
    restoreWorkspaceCaseSession(caseFile)
    onOpenTab({ kind: 'view', view: 'flow-map' })
  }

  let content = null
  if (tab.kind === 'tool') {
    content = <ToolView key={tab.title} title={tab.title} onOpenGuide={onOpenGuide} onOpenFlowStage={onOpenFlowStage} />
  } else if (tab.view === 'tools') {
    content = <Tools key={tab.category ?? ''} tools={TOOL_CATALOG} onToolClick={onToolClick} initialCategory={tab.category ?? null} />
  } else if (tab.view === 'flow-map') {
    content = <FlowMap tools={TOOL_CATALOG} onToolClick={onToolClick} onToolReferenceClick={onOpenGuide} />
  } else if (tab.view === 'lab-notes') {
    content = <LabNotes tools={TOOL_CATALOG} onToolClick={onToolClick} onOpenWorkspaceCase={onOpenWorkspaceCase} />
  } else if (tab.view === 'skills') {
    content = <Skills />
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
