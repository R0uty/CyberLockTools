/* @vitest-environment jsdom */
import { afterEach, beforeAll, describe, expect, it } from 'vitest'
import { EditorState } from '@codemirror/state'
import { ensureSyntaxTree } from '@codemirror/language'
import { markdownLanguage } from '@codemirror/lang-markdown'
import { EditorView, runScopeHandlers } from '@codemirror/view'
import { history, undo } from '@codemirror/commands'
import { taskCheckboxes, taskMarkers, toggleTask } from './taskCheckboxes'

// jsdom has no layout; stub the measuring calls CodeMirror makes.
beforeAll(() => { Range.prototype.getClientRects = () => [] })
const views = []
afterEach(() => { views.splice(0).forEach((v) => v.destroy()) })

function makeView(doc, cursor = 0) {
  const view = new EditorView({
    parent: document.body,
    state: EditorState.create({ doc, selection: { anchor: cursor }, extensions: [markdownLanguage, history(), taskCheckboxes()] }),
  })
  views.push(view)
  ensureSyntaxTree(view.state, view.state.doc.length, 5000)
  return view
}
const modEnter = (view) =>
  runScopeHandlers(view, new KeyboardEvent('keydown', { key: 'Enter', ctrlKey: true }), 'editor')

describe('taskMarkers', () => {
  it('finds [ ], [x] and [X] under any bullet', () => {
    const view = makeView('- [ ] a\n* [x] b\n+ [X] c')
    const found = taskMarkers(view.state)
    expect(found.map((m) => m.checked)).toEqual([false, true, true])
    expect(found.map((m) => view.state.sliceDoc(m.from, m.to).length)).toEqual([3, 3, 3])
  })

  it('finds none inside fences or tool blocks', () => {
    const view = makeView('```\n- [ ] a\n```\n\n```tool:jwt\n- [ ] b\n```\n\n    - [ ] c\n')
    expect(taskMarkers(view.state)).toEqual([])
  })
})

describe('toggleTask', () => {
  it('flips a marker both ways', () => {
    const view = makeView('- [ ] a')
    expect(toggleTask(view, 2)).toBe(true)
    expect(view.state.doc.toString()).toBe('- [x] a')
    toggleTask(view, 2)
    expect(view.state.doc.toString()).toBe('- [ ] a')
  })

  it('is one undo step', () => {
    const view = makeView('- [ ] a')
    toggleTask(view, 2)
    undo(view)
    expect(view.state.doc.toString()).toBe('- [ ] a')
  })

  it('does nothing away from a marker', () => {
    const view = makeView('- [ ] a')
    expect(toggleTask(view, 0)).toBe(false)
  })
})

describe('Mod-Enter', () => {
  it('toggles the task on the cursor line', () => {
    const view = makeView('- [ ] a\nplain', 5)
    expect(modEnter(view)).toBe(true)
    expect(view.state.doc.toString()).toBe('- [x] a\nplain')
  })

  it('is not handled on a plain line', () => {
    const view = makeView('- [ ] a\nplain', 10)
    expect(modEnter(view)).toBe(false)
    expect(view.state.doc.toString()).toBe('- [ ] a\nplain')
  })
})

describe('widget', () => {
  it('renders a checkbox, and raw text while the cursor touches the marker', () => {
    const view = makeView('- [x] a\n\nend', 11)
    const box = view.dom.querySelector('input.rb-task')
    expect(box.checked).toBe(true)
    expect(box.getAttribute('aria-label')).toBe('Done')
    view.dispatch({ selection: { anchor: 2 } })
    expect(view.dom.querySelector('input.rb-task')).toBeNull()
    view.dispatch({ selection: { anchor: 5 } })
    expect(view.dom.querySelector('input.rb-task')).toBeNull()
    view.dispatch({ selection: { anchor: 6 } })
    expect(view.dom.querySelector('input.rb-task')).not.toBeNull()
  })

  it('toggles once per click, both ways, without a mousedown (keyboard or assistive activation)', () => {
    const view = makeView('- [ ] a\n\nend', 11)
    view.dom.querySelector('input.rb-task').click()
    expect(view.state.doc.toString()).toBe('- [x] a\n\nend')
    view.dom.querySelector('input.rb-task').click()
    expect(view.state.doc.toString()).toBe('- [ ] a\n\nend')
  })

  it('toggles exactly once for a mousedown+click pair and keeps the selection', () => {
    const view = makeView('- [ ] a\n\nend', 11)
    const box = view.dom.querySelector('input.rb-task')
    const down = new MouseEvent('mousedown', { bubbles: true, cancelable: true, button: 0 })
    box.dispatchEvent(down)
    expect(down.defaultPrevented).toBe(true)
    box.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, button: 0 }))
    expect(view.state.doc.toString()).toBe('- [x] a\n\nend')
    expect(view.state.selection.main.head).toBe(11)
  })

  it('does not toggle on a modified click', () => {
    const view = makeView('- [ ] a\n\nend', 11)
    const box = view.dom.querySelector('input.rb-task')
    for (const mod of ['ctrlKey', 'metaKey', 'altKey', 'shiftKey']) {
      box.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, [mod]: true }))
    }
    expect(view.state.doc.toString()).toBe('- [ ] a\n\nend')
  })
})
