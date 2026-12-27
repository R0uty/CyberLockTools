import React, { Activity, memo } from 'react'
import LegacyView from './LegacyView.jsx'
import TabErrorBoundary from './TabErrorBoundary.jsx'

/**
 * A tool or library page that stays in place, hidden, while another tab is shown, so what was
 * typed into it is still there on return. It lives in memory only: closing the tab, locking or
 * reloading drops it.
 */
function KeptPage({ pageKey, active, onClose, ...view }) {
  return (
    <Activity mode={active ? 'visible' : 'hidden'}>
      {/* A page that failed gets a new try each time it is shown. */}
      <TabErrorBoundary tabKey={`${pageKey}:${active}`} onClose={() => onClose(pageKey)}>
        <LegacyView {...view} />
      </TabErrorBoundary>
    </Activity>
  )
}

// A hidden page has nothing to update until it is shown again.
export default memo(KeptPage, (before, after) => !before.active && !after.active)
