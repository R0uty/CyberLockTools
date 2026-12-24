import React, { useEffect, useMemo, useState } from 'react'
import { FLOWS } from '../data/flowMapConfig.js'
import { stageAtLine, stageLines } from '../flows/flowStage.js'
import '../styles/shell/shell.css'

// Loaded once, on first use, so the guidance text stays out of the startup bundle.
let loaded = null
let loading = null

function loadGuidance() {
  if (!loading) {
    loading = import('../data/flowGuidance.js').then((mod) => {
      loaded = mod.FLOW_GUIDANCE
      return loaded
    }, (err) => {
      loading = null // let a later mount try again
      throw err
    })
  }
  return loading
}

function labelOf(flow, id) {
  return flow.nodes?.find((node) => node.id === id)?.label ?? id
}

export default function FlowGuidance({ flowKey, body, cursor, onGoTo, onNewFlowNote }) {
  const flow = Object.hasOwn(FLOWS, flowKey) ? FLOWS[flowKey] : null
  const [guidance, setGuidance] = useState(loaded)
  const [failed, setFailed] = useState(false)

  useEffect(() => {
    if (loaded || !flow) return undefined
    let cancelled = false
    loadGuidance().then(
      (data) => { if (!cancelled) setGuidance(data) },
      () => { if (!cancelled) setFailed(true) }
    )
    return () => { cancelled = true }
  }, [flow])

  const lines = useMemo(() => (flow ? stageLines(String(body ?? ''), flowKey) : new Map()), [body, flowKey, flow])
  const stage = useMemo(() => (flow && cursor ? stageAtLine(flowKey, cursor.text) : null), [flow, flowKey, cursor])

  if (!flow) return null

  const stageButton = (id) => (
    <button type="button" className="rb-side__guidance-go" aria-label={`Go to ${labelOf(flow, id)}`} onClick={() => onGoTo?.(lines.get(id))}>
      {labelOf(flow, id)}
    </button>
  )
  const flowButton = (key) => {
    if (!Object.hasOwn(FLOWS, key)) return null
    const { label } = FLOWS[key]
    return (
      <button type="button" className="rb-side__guidance-go" aria-label={`Create a new note from ${label}`} onClick={() => onNewFlowNote?.(key)}>
        New note from flow: {label}
      </button>
    )
  }
  const target = (id) => (lines.has(id) ? stageButton(id) : <span>{labelOf(flow, id)}</span>)

  const entry = stage ? guidance?.[flowKey]?.[stage] : null

  let content
  if (failed) content = <p className="rb-side__error">Guidance could not be loaded</p>
  else if (!guidance) content = <p className="rb-side__empty">Loading guidance…</p>
  else if (entry) {
    content = (
      <>
        <p className="rb-side__guidance-stage">{labelOf(flow, stage)}</p>
        <p className="rb-side__guidance-text">{entry.text}</p>
        <p className="rb-side__guidance-label">Why this matters</p>
        <p className="rb-side__guidance-text">{entry.why}</p>
        <p className="rb-side__guidance-label">A real signal</p>
        <p className="rb-side__guidance-text">{entry.signal}</p>
        {entry.outcomes?.length > 0 && (
          <>
            <p className="rb-side__guidance-label">Outcomes</p>
            <ul className="rb-side__guidance-outcomes">
              {entry.outcomes.map((outcome, index) => (
                <li key={index} className="rb-side__guidance-outcome">
                  <span className="rb-side__guidance-when">{outcome.when ?? 'Next'}</span>
                  {outcome.next ? <> {target(outcome.next)}</> : null}
                  {outcome.flow ? <> {flowButton(outcome.flow)}</> : null}
                  {outcome.note ? <span className="rb-side__line">{outcome.note}</span> : null}
                </li>
              ))}
            </ul>
          </>
        )}
      </>
    )
  } else {
    const stages = (flow.stages ?? []).filter((id) => id !== 'start')
    content = (
      <>
        <p className="rb-side__guidance-text">{flow.summary}</p>
        <p className="rb-side__empty">Put the cursor on a checklist item to see its guidance.</p>
        <ul className="rb-side__guidance-outcomes">
          {stages.map((id) => (
            <li key={id} className="rb-side__guidance-outcome">{target(id)}</li>
          ))}
        </ul>
      </>
    )
  }

  return (
    <section className="rb-side__section rb-side__guidance" aria-label="Flow guidance">
      <h2 className="rb-side__heading">Flow guidance</h2>
      <p className="rb-side__guidance-flow">{flow.label}</p>
      {content}
    </section>
  )
}
