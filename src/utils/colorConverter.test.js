import { describe, expect, it } from 'vitest'
import {
  formatHsl,
  formatHsv,
  formatRgb,
  getColorInfo,
  hexToRgb,
  hslToRgb,
  hsvToRgb,
  parseHsl,
  parseRgb,
  rgbToHex,
  rgbToHsl,
  rgbToHsv,
} from './colorConverter'

describe('colorConverter utilities', () => {
  it('converts hex to RGB', () => {
    expect(hexToRgb('#ff0000')).toEqual({ r: 255, g: 0, b: 0 })
    expect(hexToRgb('00ff00')).toEqual({ r: 0, g: 255, b: 0 })
  })

  it('returns null for invalid hex', () => {
    expect(hexToRgb('#zzzzzz')).toBeNull()
  })

  it('converts RGB to hex', () => {
    expect(rgbToHex(255, 0, 0)).toBe('#FF0000')
    expect(rgbToHex(0, 0, 0)).toBe('#000000')
  })

  it('round-trips hex through RGB and HSL', () => {
    const rgb = hexToRgb('#336699')
    const hsl = rgbToHsl(rgb.r, rgb.g, rgb.b)
    const back = hslToRgb(hsl.h, hsl.s, hsl.l)
    expect(rgbToHex(back.r, back.g, back.b)).toBe('#336699')
  })

  it('round-trips RGB through HSV', () => {
    const hsv = rgbToHsv(0, 128, 255)
    const back = hsvToRgb(hsv.h, hsv.s, hsv.v)
    expect(back.r).toBe(0)
    expect(back.g).toBe(128)
    expect(back.b).toBe(255)
  })

  it('parses RGB strings', () => {
    expect(parseRgb('rgb(255, 0, 0)')).toEqual({ r: 255, g: 0, b: 0 })
    expect(parseRgb('nope')).toBeNull()
  })

  it('parses HSL strings', () => {
    expect(parseHsl('hsl(0, 100%, 50%)')).toEqual({ h: 0, s: 100, l: 50 })
    expect(parseHsl('nope')).toBeNull()
  })

  it('formats color strings', () => {
    expect(formatRgb({ r: 1, g: 2, b: 3 })).toBe('rgb(1, 2, 3)')
    expect(formatHsl({ h: 1, s: 2, l: 3 })).toBe('hsl(1, 2%, 3%)')
    expect(formatHsv({ h: 1, s: 2, v: 3 })).toBe('hsv(1, 2%, 3%)')
  })

  it('builds color info with complementary and brightness', () => {
    const info = getColorInfo({ r: 0, g: 0, b: 0 })
    expect(info.hex).toBe('#000000')
    expect(info.complementary).toBe('#FFFFFF')
    expect(info.isDark).toBe(true)
  })
})