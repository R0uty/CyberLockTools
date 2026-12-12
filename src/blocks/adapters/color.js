import {
  hexToRgb, hslToRgb, parseHsl, parseRgb,
  rgbToHex, rgbToHsl, rgbToHsv, formatRgb, formatHsl, formatHsv,
} from '../../utils/colorConverter.js'

function parseColor(text) {
  if (/^hsl/i.test(text)) {
    const hsl = parseHsl(text)
    return hsl && hslToRgb(hsl.h, hsl.s, hsl.l)
  }
  if (/^#?[a-f\d]{6}$/i.test(text)) return hexToRgb(text)
  return parseRgb(text)
}

export default {
  slug: 'color',
  fields: [{ name: 'color', label: 'Color (hex, rgb() or hsl())', kind: 'text' }],
  defaults: { color: '' },
  run({ color }) {
    const text = String(color).trim()
    if (!text) return { output: '' }
    const rgb = parseColor(text)
    if (!rgb) return { error: 'Unrecognised color. Use #RRGGBB, rgb(r, g, b) or hsl(h, s%, l%).' }
    return {
      output: [
        `HEX: ${rgbToHex(rgb.r, rgb.g, rgb.b)}`,
        `RGB: ${formatRgb(rgb)}`,
        `HSL: ${formatHsl(rgbToHsl(rgb.r, rgb.g, rgb.b))}`,
        `HSV: ${formatHsv(rgbToHsv(rgb.r, rgb.g, rgb.b))}`,
      ].join('\n'),
    }
  },
}
