// Covering and cropping an image. Rectangles are `{ x, y, w, h }` in the image's own pixels.

export const COVER_COLOR = '#000000'
const MIN_SIDE = 4
const JPEG_QUALITY = 0.92

const clamp = (value, min, max) => Math.min(max, Math.max(min, value))

/** Where a pointer at (clientX, clientY) is in the image, given the canvas's box on screen. */
export function toImagePoint({ clientX, clientY }, box, { width, height }) {
  if (!box.width || !box.height) return { x: 0, y: 0 }
  return {
    x: clamp(((clientX - box.left) / box.width) * width, 0, width),
    y: clamp(((clientY - box.top) / box.height) * height, 0, height),
  }
}

/**
 * The rectangle between two points in any order, or null when it is too small to be meant.
 * Rounded outward to whole pixels: a covered edge must not keep a blend of what was under it.
 */
export function rectBetween(a, b, { width, height }) {
  const left = clamp(Math.floor(Math.min(a.x, b.x)), 0, width)
  const top = clamp(Math.floor(Math.min(a.y, b.y)), 0, height)
  const right = clamp(Math.ceil(Math.max(a.x, b.x)), 0, width)
  const bottom = clamp(Math.ceil(Math.max(a.y, b.y)), 0, height)
  const rect = { x: left, y: top, w: right - left, h: bottom - top }
  return rect.w >= Math.min(MIN_SIDE, width) && rect.h >= Math.min(MIN_SIDE, height) ? rect : null
}

/** The first rectangle drawn from the keyboard: a fifth of the image, in its middle. */
export function middleRect({ width, height }) {
  const w = Math.max(1, Math.round(width / 5))
  const h = Math.max(1, Math.round(height / 5))
  return { x: Math.floor((width - w) / 2), y: Math.floor((height - h) / 2), w, h }
}

/** `rect` after an arrow key: moved, or resized from its bottom right corner with Shift. */
export function nudgeRect(rect, key, resize, { width, height }) {
  const stepX = Math.max(1, Math.round(width / 100))
  const stepY = Math.max(1, Math.round(height / 100))
  const dx = { ArrowLeft: -stepX, ArrowRight: stepX }[key] ?? 0
  const dy = { ArrowUp: -stepY, ArrowDown: stepY }[key] ?? 0
  if (resize) {
    return {
      ...rect,
      w: clamp(rect.w + dx, Math.min(MIN_SIDE, width), width - rect.x),
      h: clamp(rect.h + dy, Math.min(MIN_SIDE, height), height - rect.y),
    }
  }
  return { ...rect, x: clamp(rect.x + dx, 0, width - rect.w), y: clamp(rect.y + dy, 0, height - rect.h) }
}

/** Covers and crop from the list of edits, in the order made. The last crop counts. */
export function resultOf(edits) {
  return {
    covers: edits.filter((edit) => edit.tool === 'cover').map((edit) => edit.rect),
    crop: edits.filter((edit) => edit.tool === 'crop').at(-1)?.rect ?? null,
  }
}

/**
 * Draws `source` with the edits applied and resolves to the new file. The covered pixels are
 * replaced, not hidden. A photo stays a JPEG, as a PNG of it could pass the size limit.
 */
export function renderEdited(source, { width, height }, edits, type, canvas = document.createElement('canvas')) {
  const { covers, crop } = resultOf(edits)
  const area = crop ?? { x: 0, y: 0, w: width, h: height }
  canvas.width = area.w
  canvas.height = area.h
  const context = canvas.getContext('2d')
  if (!context) return Promise.reject(new Error('This browser could not edit the image.'))
  context.drawImage(source, -area.x, -area.y)
  context.fillStyle = COVER_COLOR
  for (const { x, y, w, h } of covers) context.fillRect(x - area.x, y - area.y, w, h)
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => (blob ? resolve(blob) : reject(new Error('This browser could not edit the image.'))),
      type === 'image/jpeg' ? type : 'image/png',
      JPEG_QUALITY,
    )
  })
}
