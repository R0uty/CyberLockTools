import { syntaxTree } from '@codemirror/language'
import { StateEffect } from '@codemirror/state'
import { Decoration, EditorView, ViewPlugin, WidgetType } from '@codemirror/view'
import { imageNameFromHref } from '../vault/images.js'
import { needsRebuild } from './livePreview.js'

const IMAGE = /^!\[([^\]]*)\]\(([^()\s]+)\)$/

// Dispatched when an image has loaded, so its picture replaces the placeholder.
export const imagesChanged = StateEffect.define()

class ImageWidget extends WidgetType {
  constructor(alt, url) {
    super()
    this.alt = alt
    this.url = url
  }

  eq(other) {
    return other.alt === this.alt && other.url === this.url
  }

  toDOM(view) {
    if (!this.url) {
      const note = document.createElement('span')
      note.className = 'rb-image-note'
      note.textContent = this.url === null ? '[image not found]' : '[loading image…]'
      return note
    }
    const img = document.createElement('img')
    img.className = 'rb-md-image'
    img.alt = this.alt
    img.onload = () => view.requestMeasure()
    img.src = this.url
    return img
  }
}

// Stored images in `ranges`, and whether the selection is on their line.
export function noteImageRanges(state, ranges = [{ from: 0, to: state.doc.length }]) {
  const found = new Map()
  for (const range of ranges) {
    syntaxTree(state).iterate({
      ...range,
      enter: ({ name, from, to }) => {
        if (name !== 'Image') return
        const match = IMAGE.exec(state.sliceDoc(from, to))
        const image = match && imageNameFromHref(match[2])
        if (!image) return
        const line = state.doc.lineAt(from)
        const active = state.selection.ranges.some((r) => r.from <= line.to && r.to >= line.from)
        found.set(from, { from, to, alt: match[1], name: image, active })
      },
    })
  }
  return [...found.values()]
}

// The picture stands in for its Markdown; on the cursor's line the Markdown shows beside it.
export function noteImages(urlFor) {
  const build = (view) => Decoration.set(
    noteImageRanges(view.state, view.visibleRanges).map(({ from, to, alt, name, active }) => {
      const widget = new ImageWidget(alt, urlFor(name))
      return active ? Decoration.widget({ widget, side: 1 }).range(to) : Decoration.replace({ widget }).range(from, to)
    }),
    true,
  )
  return ViewPlugin.fromClass(
    class {
      constructor(view) {
        this.decorations = build(view)
      }

      update(update) {
        if (needsRebuild(update) || update.transactions.some((tr) => tr.effects.some((e) => e.is(imagesChanged)))) {
          this.decorations = build(update.view)
        }
      }
    },
    { decorations: (plugin) => plugin.decorations },
  )
}

const imageFiles = (data) => [...(data?.files ?? [])].filter((file) => file.type.startsWith('image/'))

// `onImages(files)` gets pasted or dropped images. Copied table cells come with a picture of
// themselves too: when there is text, the text is what is pasted.
export function imageInput(onImages) {
  return EditorView.domEventHandlers({
    paste(event) {
      const files = imageFiles(event.clipboardData)
      if (files.length === 0 || event.clipboardData.getData('text/plain')) return false
      event.preventDefault()
      onImages(files)
      return true
    },
    drop(event, view) {
      const files = imageFiles(event.dataTransfer)
      if (files.length === 0) return false
      event.preventDefault()
      const at = view.posAtCoords({ x: event.clientX, y: event.clientY })
      if (at !== null) view.dispatch({ selection: { anchor: at } })
      onImages(files)
      return true
    },
  })
}
