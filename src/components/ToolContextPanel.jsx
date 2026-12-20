import React from 'react'

export default function ToolContextPanel({
  toolTitle,
  relatedGuides,
  relatedFlows,
  onOpenGuide,
  onNewFlowNote,
}) {
  if (!toolTitle) {
    return null
  }

  return (
    <aside className="tool-context-panel" aria-label="Related references">
      <div className="tool-context-header">
        <h3>Related Next Steps</h3>
        <p>Jump to relevant pentesting guides or start a note from a matching flow.</p>
      </div>

      <div className="tool-context-grid">
        <section className="tool-context-section" aria-label="Related guides">
          <h4>Related Guides</h4>
          {relatedGuides.length ? (
            <div className="tool-context-chip-list">
              {relatedGuides.map((guideName) => (
                <button
                  key={`${toolTitle}-guide-${guideName}`}
                  type="button"
                  className="tool-context-chip"
                  onClick={() => onOpenGuide?.(guideName)}
                >
                  {guideName}
                </button>
              ))}
            </div>
          ) : (
            <p className="tool-context-empty">No mapped guide yet for this tool.</p>
          )}
        </section>

        <section className="tool-context-section" aria-label="Related flows">
          <h4>Related Flows</h4>
          {relatedFlows.length ? (
            <div className="tool-context-chip-list">
              {relatedFlows.map((flow) => (
                <button
                  key={`${toolTitle}-${flow.flowKey}`}
                  type="button"
                  className="tool-context-chip tool-context-chip--flow"
                  onClick={() => onNewFlowNote?.(flow.flowKey)}
                >
                  New note from flow: {flow.label}
                </button>
              ))}
            </div>
          ) : (
            <p className="tool-context-empty">No mapped flow yet for this tool.</p>
          )}
        </section>
      </div>
    </aside>
  )
}
