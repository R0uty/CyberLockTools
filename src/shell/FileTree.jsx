import React, { useId, useMemo, useState } from 'react'
import { buildTree, itemKey, visibleKeys } from './tree.js'
import '../styles/shell/shell.css'

const indentFor = (depth) => ({ paddingLeft: `${depth * 14 + 8}px` })

function Folder({ node, depth, list }) {
  const toggleId = useId()
  const open = !list.collapsed.has(node.path)
  const stop = list.tabStop === itemKey(node) ? 0 : -1
  return (
    <li role="treeitem" aria-expanded={open} aria-labelledby={toggleId} tabIndex={stop} data-key={itemKey(node)}>
      <div className="rb-tree__row rb-tree__folder" style={indentFor(depth)}>
        <button type="button" id={toggleId} className="rb-tree__toggle" tabIndex={-1} onClick={() => list.toggle(node.path)}>
          <span className="rb-tree__chevron" aria-hidden="true">{open ? '▾' : '▸'}</span>
          {node.name}
        </button>
        <button
          type="button"
          className="rb-tree__add"
          aria-label={`New note in ${node.name}`}
          tabIndex={stop}
          onClick={() => list.onCreate(node.path)}
        >
          +
        </button>
      </div>
      {open && (
        <ul role="group" className="rb-tree__group">
          <Branch nodes={node.children} depth={depth + 1} list={list} />
        </ul>
      )}
    </li>
  )
}

function Branch({ nodes, depth, list }) {
  return nodes.map((node) => {
    const key = itemKey(node)
    if (node.type === 'folder') return <Folder key={key} node={node} depth={depth} list={list} />
    const active = node.noteId === list.activeNoteId
    return (
      <li
        key={key}
        role="treeitem"
        tabIndex={list.tabStop === key ? 0 : -1}
        data-key={key}
        aria-selected={active}
        className={`rb-tree__row rb-tree__note${active ? ' is-active' : ''}`}
        style={indentFor(depth)}
        onClick={() => list.onOpen(node.noteId)}
      >
        {node.name}
      </li>
    )
  })
}

const itemOf = (element) => element?.closest?.('[role="treeitem"]') ?? null

function focusItem(item) {
  if (!item) return
  // A folder's item includes everything in it: bring only its own row into view.
  item.focus({ preventScroll: true })
  const row = item.querySelector(':scope > .rb-tree__folder') ?? item
  row.scrollIntoView?.({ block: 'nearest' })
}

export default function FileTree({ notes, activeNoteId, onOpen, onCreate }) {
  const [collapsed, setCollapsed] = useState(() => new Set())
  // The item with the focus, while the focus is in the list.
  const [focusedKey, setFocusedKey] = useState(null)
  const tree = useMemo(() => buildTree(notes), [notes])
  const shown = useMemo(() => visibleKeys(tree, collapsed), [tree, collapsed])
  const toggle = (path) =>
    setCollapsed((prev) => {
      const next = new Set(prev)
      if (next.has(path)) next.delete(path)
      else next.add(path)
      return next
    })

  // Tab stops once in the list: where the focus is, else at the open note, else at the top.
  const tabStop = [focusedKey, `note:${activeNoteId}`].find((key) => shown.includes(key)) ?? shown[0]

  const onKeyDown = (event) => {
    // Alt with an arrow is the browser's Back and Forward.
    if (event.ctrlKey || event.metaKey || event.altKey || event.shiftKey) return
    const item = itemOf(event.target)
    if (!item) return
    const items = [...event.currentTarget.querySelectorAll('[role="treeitem"]')]
    const at = items.indexOf(item)
    const expanded = item.getAttribute('aria-expanded')
    // The folder's own buttons handle these two themselves.
    const onItem = event.target === item
    if (event.key === 'ArrowDown') focusItem(items[at + 1])
    else if (event.key === 'ArrowUp') focusItem(items[at - 1])
    else if (event.key === 'Home') focusItem(items[0])
    else if (event.key === 'End') focusItem(items.at(-1))
    else if (event.key === 'ArrowRight') {
      if (expanded === 'false') item.querySelector('.rb-tree__toggle').click()
      else if (expanded === 'true') focusItem(items[at + 1])
    } else if (event.key === 'ArrowLeft') {
      if (expanded === 'true') item.querySelector('.rb-tree__toggle').click()
      else focusItem(itemOf(item.parentElement))
    } else if ((event.key === 'Enter' || event.key === ' ') && onItem) {
      if (expanded === null) item.click()
      else item.querySelector('.rb-tree__toggle').click()
    } else return
    event.preventDefault()
  }

  return (
    <div className="rb-tree">
      <div className="rb-tree__header">
        <button type="button" className="rb-tree__new" onClick={() => onCreate('')}>
          New note
        </button>
      </div>
      {tree.length === 0 ? (
        <p className="rb-tree__empty">No notes yet</p>
      ) : (
        <ul
          role="tree"
          aria-label="Notes"
          className="rb-tree__list"
          onKeyDown={onKeyDown}
          onFocus={(event) => setFocusedKey(itemOf(event.target)?.dataset.key ?? null)}
          onBlur={(event) => {
            if (!event.currentTarget.contains(event.relatedTarget)) setFocusedKey(null)
          }}
        >
          <Branch nodes={tree} depth={0} list={{ collapsed, toggle, tabStop, activeNoteId, onOpen, onCreate }} />
        </ul>
      )}
    </div>
  )
}
