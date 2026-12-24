import React, { useEffect, useId, useRef, useState } from 'react'
import { COVER_COLOR, middleRect, nudgeRect, rectBetween, renderEdited, resultOf, toImagePoint } from './edits.js'
import '../styles/shell/backup.css'
import '../styles/shell/imageEditor.css'

const FOCUSABLE = 'input, button, canvas, [tabindex]:not([tabindex="-1"])'
const NOT_FOUND = 'This image is not stored in this browser.'
const NOT_OPENED = 'This image could not be opened.'

function loadPicture(url) {
  return new Promise((resolve, reject) => {
    const img = new Image()
    img.onload = () => resolve(img)
    img.onerror = () => reject(new Error(NOT_OPENED))
    img.src = url
  })
}

function outline(context, { x, y, w, h }, width) {
  for (const [color, dash] of [['#ffffff', []], ['#1f4e9e', [width * 4, width * 3]]]) {
    context.strokeStyle = color
    context.lineWidth = width
    context.setLineDash(dash)
    context.strokeRect(x, y, w, h)
  }
  context.setLineDash([])
}

// What the editor shows: the picture, the covers, the part a crop drops dimmed, and outlines
// that are never saved.
function paint(canvas, picture, size, edits, draft, tool) {
  const context = canvas.getContext('2d')
  if (!context) return
  const { covers, crop } = resultOf(edits)
  const line = Math.max(1, size.width / 500)
  context.clearRect(0, 0, size.width, size.height)
  context.drawImage(picture, 0, 0)
  context.fillStyle = COVER_COLOR
  for (const { x, y, w, h } of covers) context.fillRect(x, y, w, h)
  for (const rect of covers) outline(context, rect, line)
  const shownCrop = draft && tool === 'crop' ? draft : crop
  if (shownCrop) {
    const { x, y, w, h } = shownCrop
    context.fillStyle = 'rgba(0, 0, 0, 0.6)'
    context.fillRect(0, 0, size.width, y)
    context.fillRect(0, y + h, size.width, size.height - y - h)
    context.fillRect(0, y, x, h)
    context.fillRect(x + w, y, size.width - x - w, h)
    outline(context, shownCrop, line)
  }
  if (draft && tool === 'cover') {
    context.fillStyle = 'rgba(0, 0, 0, 0.7)'
    context.fillRect(draft.x, draft.y, draft.w, draft.h)
    outline(context, draft, line)
  }
}

/**
 * Covers or crops the stored image `name`. `onSave(blob)` stores the result and points the note
 * at it; when it rejects, the message shows here and nothing drawn is lost.
 */
export default function ImageEditor({ store, vaultId, name, onSave, onClose }) {
  const [picture, setPicture] = useState(null)
  const [tool, setTool] = useState('cover')
  const [edits, setEdits] = useState([])
  const [draft, setDraft] = useState(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const dialogRef = useRef(null)
  const canvasRef = useRef(null)
  const startRef = useRef(null)
  const headingId = useId()
  const hintId = useId()

  useEffect(() => {
    const opener = document.activeElement
    dialogRef.current?.querySelector('input')?.focus()
    return () => {
      if (opener?.isConnected) opener.focus()
    }
  }, [])

  useEffect(() => {
    let live = true
    let url = null
    const load = async () => {
      const image = await store.getImage(vaultId, name)
      if (!image) throw new Error(NOT_FOUND)
      if (!live) return
      url = URL.createObjectURL(new Blob([image.data], { type: image.type }))
      const element = await loadPicture(url)
      if (live) setPicture({ element, type: image.type, size: { width: element.naturalWidth, height: element.naturalHeight } })
    }
    load().catch((err) => {
      if (live) setError(err?.message || NOT_OPENED)
    })
    return () => {
      live = false
      if (url) URL.revokeObjectURL(url)
    }
  }, [store, vaultId, name])

  useEffect(() => {
    if (picture && canvasRef.current) paint(canvasRef.current, picture.element, picture.size, edits, draft, tool)
  }, [picture, edits, draft, tool])

  // A box on screen counts even when it was not set with Enter: it already looks covered.
  const shown = draft ? [...edits, { tool, rect: draft }] : edits

  const close = () => {
    if (!busy) onClose()
  }

  const commit = (rect) => {
    setDraft(null)
    if (rect) setEdits((all) => [...all, { tool, rect }])
  }

  const pointOf = (event) => toImagePoint(event, canvasRef.current.getBoundingClientRect(), picture.size)
  const onPointerDown = (event) => {
    if (event.button !== 0 || busy) return
    startRef.current = pointOf(event)
    setDraft(null)
    event.currentTarget.setPointerCapture?.(event.pointerId)
  }
  const onPointerMove = (event) => {
    if (startRef.current) setDraft(rectBetween(startRef.current, pointOf(event), picture.size))
  }
  const onPointerUp = (event) => {
    if (!startRef.current) return
    const rect = rectBetween(startRef.current, pointOf(event), picture.size)
    startRef.current = null
    commit(rect)
  }
  const onPointerCancel = () => {
    startRef.current = null
    setDraft(null)
  }

  const onCanvasKeyDown = (event) => {
    if (busy) return
    if (event.key.startsWith('Arrow')) {
      event.preventDefault()
      setDraft(draft ? nudgeRect(draft, event.key, event.shiftKey, picture.size) : middleRect(picture.size))
    } else if (event.key === 'Enter' && draft) {
      event.preventDefault()
      commit(draft)
    }
  }

  const onKeyDown = (event) => {
    if (event.key === 'Escape') {
      event.preventDefault()
      event.stopPropagation()
      // The first Escape drops a rectangle being drawn, not the whole edit.
      if (draft) onPointerCancel()
      else close()
    } else if (event.key === 'Tab') {
      const items = [...dialogRef.current.querySelectorAll(FOCUSABLE)].filter((el) => !el.disabled && !(el.type === 'radio' && !el.checked))
      if (items.length === 0) return
      const first = items[0]
      const last = items[items.length - 1]
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault()
        last.focus()
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault()
        first.focus()
      }
    }
  }

  const save = async () => {
    setBusy(true)
    setError('')
    try {
      await onSave(await renderEdited(picture.element, picture.size, shown, picture.type))
    } catch (err) {
      setError(err?.message || 'The image could not be saved.')
      setBusy(false)
    }
  }

  const choose = (next) => {
    commit(draft)
    setTool(next)
  }

  return (
    <div className="rb-backup__backdrop rb-image-edit__backdrop">
      <div className="rb-backup rb-image-edit" role="dialog" aria-modal="true" aria-labelledby={headingId} ref={dialogRef} onKeyDown={onKeyDown}>
        <h2 className="rb-backup__title" id={headingId}>Edit image</h2>
        <div className="rb-image-edit__tools" role="radiogroup" aria-label="Tool">
          <label><input type="radio" name="rb-image-tool" checked={tool === 'cover'} onChange={() => choose('cover')} /> Cover</label>
          <label><input type="radio" name="rb-image-tool" checked={tool === 'crop'} onChange={() => choose('crop')} /> Crop</label>
        </div>
        <p className="rb-backup__hint" id={hintId}>
          {tool === 'cover' ? 'Drag over anything that must not be seen.' : 'Drag around the part to keep.'}
          {' With the keyboard: arrow keys move a box, Shift and arrow keys resize it, Enter sets it.'}
        </p>
        {picture ? (
          <canvas
            ref={canvasRef}
            className="rb-image-edit__canvas"
            width={picture.size.width}
            height={picture.size.height}
            tabIndex={0}
            role="application"
            aria-label="Image to edit"
            aria-describedby={hintId}
            onPointerDown={onPointerDown}
            onPointerMove={onPointerMove}
            onPointerUp={onPointerUp}
            onPointerCancel={onPointerCancel}
            onKeyDown={onCanvasKeyDown}
          />
        ) : !error && <p className="rb-backup__status">Loading image…</p>}
        {picture?.type === 'image/gif' && (
          <p className="rb-backup__warning">An animated image keeps only its first frame.</p>
        )}
        <p className="rb-backup__warning">
          Saving deletes the original from this vault unless another note uses it. Backups and exports you already made still have it.
        </p>
        {error && <p className="rb-backup__error" role="alert">{error}</p>}
        <p className="rb-image-edit__count" role="status">
          {shown.length === 0 ? 'No changes yet' : `${shown.length} ${shown.length === 1 ? 'change' : 'changes'}`}
        </p>
        <div className="rb-backup__actions">
          <button type="button" className="rb-button" disabled={busy || shown.length === 0} onClick={() => (draft ? setDraft(null) : setEdits(edits.slice(0, -1)))}>Undo last</button>
          <button type="button" className="rb-button" disabled={busy} onClick={close}>Cancel</button>
          <button type="button" className="rb-button rb-backup__submit" disabled={busy || !picture || shown.length === 0} onClick={save}>
            {busy ? 'Saving…' : 'Save image'}
          </button>
        </div>
      </div>
    </div>
  )
}
