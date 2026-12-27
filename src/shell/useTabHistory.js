import { useEffect, useRef } from 'react'
import { tabKey } from './workspace.js'

const read = () => window.history.state?.rootbook ?? null
const stateFor = (index, key) => ({ ...window.history.state, rootbook: { index, key } })

/**
 * Lets the browser's Back and Forward move between the open tabs.
 *
 * Every tab the user goes to is one history entry holding its key (ids and tool names, never note
 * titles or text). Entries of tabs closed since are passed over, so Back leaves the app only when
 * no earlier tab is left. `intercept` returns true when something open over the tabs, such as a
 * dialog, takes the press; the tabs then stay as they are.
 */
export function useTabHistory({ tabs, activeKey, onActivate, intercept }) {
  // Where this page is in the history, and the tab shown there.
  const entryRef = useRef(null)
  const latestRef = useRef(null)
  useEffect(() => {
    latestRef.current = { tabs, onActivate, intercept }
  })

  useEffect(() => {
    const entry = entryRef.current
    if (!entry) {
      // First run. After a reload the entry already has its place.
      const index = read()?.index ?? 0
      window.history.replaceState(stateFor(index, activeKey), '')
      entryRef.current = { index, key: activeKey }
      return
    }
    if (entry.key === activeKey) return
    // A tab that was just closed gives its entry to the one shown instead.
    if (tabs.some((tab) => tabKey(tab) === entry.key)) {
      window.history.pushState(stateFor(entry.index + 1, activeKey), '')
      entryRef.current = { index: entry.index + 1, key: activeKey }
    } else {
      window.history.replaceState(stateFor(entry.index, activeKey), '')
      entryRef.current = { index: entry.index, key: activeKey }
    }
  }, [tabs, activeKey])

  useEffect(() => {
    const onPopState = () => {
      const entry = entryRef.current
      const target = read()
      if (!target) {
        // An entry the browser made itself, e.g. for a link within the page.
        window.history.replaceState(stateFor(entry.index + 1, entry.key), '')
        entryRef.current = { index: entry.index + 1, key: entry.key }
        return
      }
      // Back where the tabs are, after an intercepted press.
      if (target.index === entry.index) return
      const { tabs: open, onActivate: activate, intercept: taken } = latestRef.current
      if (taken()) {
        window.history.go(entry.index - target.index)
        return
      }
      const usable = target.key !== entry.key && open.some((tab) => tabKey(tab) === target.key)
      entryRef.current = { index: target.index, key: usable ? target.key : entry.key }
      if (usable) activate(target.key)
      else window.history.go(target.index < entry.index ? -1 : 1)
    }
    window.addEventListener('popstate', onPopState)
    return () => window.removeEventListener('popstate', onPopState)
  }, [])
}
