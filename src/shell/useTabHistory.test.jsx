/* @vitest-environment jsdom */
import { useReducer } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, renderHook, waitFor } from '@testing-library/react'
import { useTabHistory } from './useTabHistory.js'
import { initialWorkspace, workspaceReducer } from './workspace.js'

const tool = (title) => ({ kind: 'tool', title })
const settle = () => act(() => new Promise((resolve) => setTimeout(resolve, 60)))

function setup(intercept = () => false, start = initialWorkspace) {
  const { result } = renderHook(() => {
    const [state, dispatch] = useReducer(workspaceReducer, start)
    useTabHistory({
      tabs: state.tabs,
      activeKey: state.activeKey,
      onActivate: (key) => dispatch({ type: 'activate', key }),
      intercept,
    })
    return { state, dispatch }
  })
  return {
    result,
    open: (title) => act(() => result.current.dispatch({ type: 'open', tab: tool(title) })),
    close: (title) => act(() => result.current.dispatch({ type: 'close', key: `tool:${title}` })),
    shows: (title) => waitFor(() => expect(result.current.state.activeKey).toBe(`tool:${title}`)),
  }
}

describe('useTabHistory', () => {
  // Stands for the page before the app.
  beforeEach(() => {
    window.history.pushState({ outside: true }, '')
    window.history.pushState(null, '')
  })
  afterEach(async () => {
    cleanup()
    await settle()
  })

  it('goes back and forward through the tabs', async () => {
    const app = setup()
    app.open('A')
    app.open('B')
    app.open('C')
    window.history.back()
    await app.shows('B')
    window.history.back()
    await app.shows('A')
    window.history.forward()
    await app.shows('B')
  })

  it('follows visits, not the order of the tabs', async () => {
    const app = setup()
    app.open('A')
    app.open('B')
    app.open('A')
    window.history.back()
    await app.shows('B')
    window.history.back()
    await app.shows('A')
  })

  it('passes over tabs that were closed', async () => {
    const app = setup()
    app.open('A')
    app.open('B')
    app.open('C')
    app.close('B')
    window.history.back()
    await app.shows('A')
    window.history.forward()
    await app.shows('C')
  })

  it('leaves the app when no earlier tab is left', async () => {
    const app = setup()
    app.open('A')
    app.open('B')
    app.close('B')
    app.shows('A')
    window.history.back()
    await waitFor(() => expect(window.history.state?.outside).toBe(true))
  })

  it('stays on the tab when something open over it takes the press', async () => {
    const intercept = vi.fn(() => true)
    const app = setup(intercept)
    app.open('A')
    app.open('B')
    window.history.back()
    await waitFor(() => expect(intercept).toHaveBeenCalledTimes(1))
    await settle()
    expect(app.result.current.state.activeKey).toBe('tool:B')
    expect(window.history.state.rootbook.key).toBe('tool:B')

    intercept.mockReturnValue(false)
    window.history.back()
    await app.shows('A')
  })

  it('still knows the earlier tabs after a reload', async () => {
    const first = setup()
    first.open('A')
    first.open('B')
    const saved = first.result.current.state
    cleanup()
    const second = setup(undefined, saved)
    window.history.back()
    await second.shows('A')
  })
})
