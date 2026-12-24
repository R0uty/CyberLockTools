import { describe, expect, it } from 'vitest'
import { COVER_COLOR, middleRect, nudgeRect, rectBetween, renderEdited, resultOf, toImagePoint } from './edits.js'

const SIZE = { width: 200, height: 100 }

describe('toImagePoint', () => {
  const box = { left: 10, top: 20, width: 100, height: 50 }
  it('scales from the screen to the image, and stays inside it', () => {
    expect(toImagePoint({ clientX: 60, clientY: 45 }, box, SIZE)).toEqual({ x: 100, y: 50 })
    expect(toImagePoint({ clientX: -5, clientY: 999 }, box, SIZE)).toEqual({ x: 0, y: 100 })
    expect(toImagePoint({ clientX: 5, clientY: 5 }, { left: 0, top: 0, width: 0, height: 0 }, SIZE)).toEqual({ x: 0, y: 0 })
  })
})

describe('rectBetween', () => {
  it('works in any direction and rounds outward to whole pixels', () => {
    const rect = { x: 10, y: 20, w: 31, h: 21 }
    expect(rectBetween({ x: 10.6, y: 20.4 }, { x: 40.1, y: 40.2 }, SIZE)).toEqual(rect)
    expect(rectBetween({ x: 40.1, y: 40.2 }, { x: 10.6, y: 20.4 }, SIZE)).toEqual(rect)
  })
  it('ignores a click or a sliver', () => {
    expect(rectBetween({ x: 5, y: 5 }, { x: 5, y: 5 }, SIZE)).toBeNull()
    expect(rectBetween({ x: 5, y: 5 }, { x: 50, y: 6 }, SIZE)).toBeNull()
  })
  it('works on an image smaller than the minimum', () => {
    expect(rectBetween({ x: 0, y: 0 }, { x: 2, y: 2 }, { width: 2, height: 2 })).toEqual({ x: 0, y: 0, w: 2, h: 2 })
  })
})

describe('keyboard rectangles', () => {
  it('starts in the middle, moves, resizes and never leaves the image', () => {
    let rect = middleRect(SIZE)
    expect(rect).toEqual({ x: 80, y: 40, w: 40, h: 20 })
    expect(nudgeRect(rect, 'ArrowRight', false, SIZE)).toEqual({ x: 82, y: 40, w: 40, h: 20 })
    expect(nudgeRect(rect, 'ArrowDown', true, SIZE)).toEqual({ x: 80, y: 40, w: 40, h: 21 })
    for (let i = 0; i < 300; i++) rect = nudgeRect(rect, 'ArrowLeft', false, SIZE)
    for (let i = 0; i < 300; i++) rect = nudgeRect(rect, 'ArrowRight', true, SIZE)
    expect(rect).toEqual({ x: 0, y: 40, w: 200, h: 20 })
  })
})

function fakeCanvas(blob = new Blob(['x'])) {
  const calls = []
  const context = {
    drawImage: (_, x, y) => calls.push(['draw', x, y]),
    fillRect: (...r) => calls.push(['fill', context.fillStyle, ...r]),
  }
  return { calls, getContext: () => context, toBlob(done, type) { calls.push(['type', type]); done(blob) } }
}
const cover = (x, y, w, h) => ({ tool: 'cover', rect: { x, y, w, h } })
const crop = (x, y, w, h) => ({ tool: 'crop', rect: { x, y, w, h } })

describe('renderEdited', () => {
  it('draws the picture, then the covers, inside the last crop', async () => {
    const canvas = fakeCanvas()
    await renderEdited({}, SIZE, [crop(0, 0, 9, 9), cover(20, 30, 40, 10), crop(10, 20, 100, 50)], 'image/png', canvas)
    expect([canvas.width, canvas.height]).toEqual([100, 50])
    expect(canvas.calls).toEqual([['draw', -10, -20], ['fill', COVER_COLOR, 10, 10, 40, 10], ['type', 'image/png']])
  })
  it('keeps the full size without a crop, a JPEG as JPEG, and the rest as PNG', async () => {
    for (const [from, to] of [['image/jpeg', 'image/jpeg'], ['image/gif', 'image/png'], ['image/webp', 'image/png']]) {
      const canvas = fakeCanvas()
      await renderEdited({}, SIZE, [cover(0, 0, 5, 5)], from, canvas)
      expect([canvas.width, canvas.height, canvas.calls.at(-1)[1]]).toEqual([200, 100, to])
    }
  })
  it('rejects when the browser cannot draw or write it', async () => {
    await expect(renderEdited({}, SIZE, [], 'image/png', { getContext: () => null })).rejects.toThrow('could not edit')
    await expect(renderEdited({}, SIZE, [], 'image/png', fakeCanvas(null))).rejects.toThrow('could not edit')
  })
  it('has no covers or crop without edits', () => expect(resultOf([])).toEqual({ covers: [], crop: null }))
})
