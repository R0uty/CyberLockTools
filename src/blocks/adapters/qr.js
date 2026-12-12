import { lazy } from 'react'

// qrcode.react loads only with the preview chunk.
const Preview = lazy(() => import('./qrPreview.jsx'))

const DEFAULTS = { text: '', size: 200, level: 'H' }

export default {
  slug: 'qr',
  fields: [
    { name: 'text', label: 'Text or URL', kind: 'textarea' },
    { name: 'size', label: 'Size', kind: 'number', min: 100, max: 500 },
    { name: 'level', label: 'Error Correction Level', kind: 'select', options: ['L', 'M', 'Q', 'H'] },
  ],
  defaults: DEFAULTS,
  run({ text }) {
    const value = String(text)
    return { output: value.trim() ? value : '' }
  },
  Preview,
}
