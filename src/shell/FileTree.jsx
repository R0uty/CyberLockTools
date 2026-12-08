import React, { useId, useMemo, useState } from 'react'
import { buildTree } from './tree.js'
import '../styles/shell/shell.css'

function Folder({ node, depth, collapsed, toggle, activeNoteId, onOpen, onCreate }) {
  const toggleId = useId()
  const indent = { paddingLeft: `${depth * 14 + 8}px` }
  const open = !collapsed.has(node.path)
  return (
    <li role="treeitem" aria-expanded={open} aria-labelledby={toggleId}>
      <div className="rb-tree__row rb-tree__folder" style={indent}>
        <button
          type="button"
          id={toggleId}
          className="rb-tree__toggle"
          aria-expanded={open}
          onClick={() => toggle(node.path)}
        >
          <span className="rb-tree__chevron" aria-hidden="true">{open ? '▾' : '▸'}</span>
          {node.name}
        </button>
        <button
          type="button"
          className="rb-tree__add"
          aria-label={`New note in ${node.name}`}
          onClick={() => onCreate(node.path)}
        >
          +
        </button>
      </div>
      {open && (
        <ul role="group" className="rb-tree__group">
          <Branch
            nodes={node.children}
            depth={depth + 1}
            collapsed={collapsed}
            toggle={toggle}
            activeNoteId={activeNoteId}
            onOpen={onOpen}
            onCreate={onCreate}
          />
        </ul>
      )}
    </li>
  )
}

function Branch({ nodes, depth, collapsed, toggle, activeNoteId, onOpen, onCreate }) {
  const indent = { paddingLeft: `${depth * 14 + 8}px` }
  return nodes.map((node) => {
    if (node.type === 'note') {
      const active = node.noteId === activeNoteId
      return (
        <li
          key={node.path}
          role="treeitem"
          tabIndex={0}
          aria-selected={active}
          className={`rb-tree__row rb-tree__note${active ? ' is-active' : ''}`}
          style={indent}
          onClick={() => onOpen(node.noteId)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') onOpen(node.noteId)
          }}
        >
          {node.name}
        </li>
      )
    }
    return (
      <Folder key={node.path} node={node} depth={depth} collapsed={collapsed} toggle={toggle} activeNoteId={activeNoteId} onOpen={onOpen} onCreate={onCreate} />
    )
  })
}

export default function FileTree({ notes, activeNoteId, onOpen, onCreate }) {
  const [collapsed, setCollapsed] = useState(() => new Set())
  const tree = useMemo(() => buildTree(notes), [notes])
  const toggle = (path) =>
    setCollapsed((prev) => {
      const next = new Set(prev)
      if (next.has(path)) next.delete(path)
      else next.add(path)
      return next
    })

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
        <ul role="tree" aria-label="Notes" className="rb-tree__list">
          <Branch
            nodes={tree}
            depth={0}
            collapsed={collapsed}
            toggle={toggle}
            activeNoteId={activeNoteId}
            onOpen={onOpen}
            onCreate={onCreate}
          />
        </ul>
      )}
    </div>
  )
}
