import { readLocalValue, writeLocalValue } from '../utils/localStorage.js'

const WORKSPACE_STORAGE_KEY = 'rootbook-workspace-v1'

const GRAPH_SCOPES = ['around', 'whole']
const VIEWS = ['tools', 'skills', 'tool-guides', 'about']

export const initialWorkspace = { vaultId: null, tabs: [], activeKey: null }

export function tabKey(tab) {
  if (tab.kind === 'note') return `note:${tab.noteId}`
  if (tab.kind === 'view') return `view:${tab.view}`
  if (tab.kind === 'report') return `report:${tab.engagementId}`
  if (tab.kind === 'graph') return 'graph'
  if (tab.kind === 'findings') return 'findings'
  return `tool:${tab.title}`
}

function isValidTab(tab) {
  if (!tab || typeof tab !== 'object') return false
  if (tab.kind === 'note') return typeof tab.noteId === 'string'
  if (tab.kind === 'view') return VIEWS.includes(tab.view)
  if (tab.kind === 'report') return typeof tab.engagementId === 'string'
  if (tab.kind === 'tool') return typeof tab.title === 'string'
  if (tab.kind === 'findings') return true
  if (tab.kind === 'graph') {
    if (tab.scope !== undefined && !GRAPH_SCOPES.includes(tab.scope)) return false
    return tab.focusId === null || typeof tab.focusId === 'string'
  }
  return false
}

// Keeps activeKey if it still points at a tab, else first tab, else null.
function settleActive(tabs, activeKey) {
  if (activeKey !== null && tabs.some(tab => tabKey(tab) === activeKey)) return activeKey
  return tabs.length ? tabKey(tabs[0]) : null
}

export function workspaceReducer(state, action) {
  switch (action.type) {
    case 'open': {
      const key = tabKey(action.tab)
      const exists = state.tabs.some(tab => tabKey(tab) === key)
      if (exists) {
        let tabs = state.tabs
        if (action.tab.kind === 'view') {
          tabs = state.tabs.map(tab => (tabKey(tab) === key ? { ...tab, category: action.tab.category } : tab))
        } else if (action.tab.kind === 'graph') {
          // A new focus starts from the default scope again; the same focus keeps the user's choice.
          tabs = state.tabs.map(tab => {
            if (tabKey(tab) !== key) return tab
            if (tab.focusId === action.tab.focusId) return tab
            const { scope: _scope, ...rest } = tab
            return { ...rest, focusId: action.tab.focusId }
          })
        }
        return { ...state, tabs, activeKey: key }
      }
      const activeIndex = state.tabs.findIndex(tab => tabKey(tab) === state.activeKey)
      const at = activeIndex === -1 ? state.tabs.length : activeIndex + 1
      const tabs = [...state.tabs.slice(0, at), action.tab, ...state.tabs.slice(at)]
      return { ...state, tabs, activeKey: key }
    }
    case 'close': {
      const index = state.tabs.findIndex(tab => tabKey(tab) === action.key)
      if (index === -1) return state
      const tabs = state.tabs.filter((_, i) => i !== index)
      if (state.activeKey !== action.key) return { ...state, tabs }
      const next = tabs[index] ?? tabs[index - 1]
      return { ...state, tabs, activeKey: next ? tabKey(next) : null }
    }
    case 'activate':
      return state.tabs.some(tab => tabKey(tab) === action.key)
        ? { ...state, activeKey: action.key }
        : state
    case 'setGraphScope': {
      if (!GRAPH_SCOPES.includes(action.scope)) return state
      return { ...state, tabs: state.tabs.map(tab => (tab.kind === 'graph' ? { ...tab, scope: action.scope } : tab)) }
    }
    case 'setVault': {
      const tabs = state.tabs
        .filter(tab => tab.kind !== 'note' && tab.kind !== 'report')
        .map(tab => (tab.kind === 'graph' ? { ...tab, focusId: null } : tab))
      return { ...state, vaultId: action.vaultId, tabs, activeKey: settleActive(tabs, state.activeKey) }
    }
    case 'pruneNotes': {
      const existing = new Set(action.existingIds)
      const tabs = state.tabs
        .filter(tab => {
          if (tab.kind === 'note') return existing.has(tab.noteId)
          if (tab.kind === 'report') return existing.has(tab.engagementId)
          return true
        })
        .map(tab => (tab.kind === 'graph' && tab.focusId !== null && !existing.has(tab.focusId) ? { ...tab, focusId: null } : tab))
      return { ...state, tabs, activeKey: settleActive(tabs, state.activeKey) }
    }
    default:
      return state
  }
}

export function loadWorkspace(read = readLocalValue) {
  let parsed
  try {
    parsed = JSON.parse(read(WORKSPACE_STORAGE_KEY, ''))
  } catch {
    return initialWorkspace
  }
  if (!parsed || typeof parsed !== 'object' || !Array.isArray(parsed.tabs)) {
    return initialWorkspace
  }
  const seen = new Set()
  const tabs = parsed.tabs.filter(tab => {
    if (!isValidTab(tab)) return false
    const key = tabKey(tab)
    if (seen.has(key)) return false
    seen.add(key)
    return true
  })
  return {
    vaultId: typeof parsed.vaultId === 'string' ? parsed.vaultId : null,
    tabs,
    activeKey: settleActive(tabs, typeof parsed.activeKey === 'string' ? parsed.activeKey : null),
  }
}

export function saveWorkspace(state, write = writeLocalValue) {
  write(WORKSPACE_STORAGE_KEY, JSON.stringify(state))
}
