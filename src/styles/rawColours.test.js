import { describe, it, expect } from 'vitest'
import { rawColoursIn, rawColoursInJs } from './rawColours.js'

describe('rawColoursIn', () => {
  it('finds hex, functions and named colours in declaration values', () => {
    expect(rawColoursIn('a{color:#fff}')).toEqual(['#fff'])
    expect(rawColoursIn('a{box-shadow:0 1px 2px rgba(0,0,0,.2)}')).toEqual(['rgba('])
    expect(rawColoursIn('a{background:white}')).toEqual(['white'])
    expect(rawColoursIn('a{color:WHITE}')).toEqual(['WHITE'])
  })
  it('ignores tokens, keywords, comments, selectors and longer names', () => {
    expect(rawColoursIn('a{color:var(--ink)}')).toEqual([])
    expect(rawColoursIn('a{color:transparent;border-color:currentColor}')).toEqual([])
    expect(rawColoursIn('/* #fff */ a{}')).toEqual([])
    expect(rawColoursIn('a{background:color-mix(in srgb, var(--ink) 20%, transparent)}')).toEqual([])
    expect(rawColoursIn('.white-box{color:var(--ink)}')).toEqual([])
    expect(rawColoursIn('a:not(.red){color:var(--ink)}')).toEqual([])
    expect(rawColoursIn('a{color:var(--white)}')).toEqual([])
  })
  it('finds colours inside nested at-rules', () => {
    expect(rawColoursIn('@media (min-width:1px){a{color:black}}')).toEqual(['black'])
  })
})

describe('rawColoursInJs', () => {
  it('finds colours inside string and template literals', () => {
    expect(rawColoursInJs("const s = { color: '#c0c0c0' }")).toEqual(['#c0c0c0'])
    expect(rawColoursInJs('const s = `rgb(1,2,3)`')).toEqual(['rgb('])
  })
  it('ignores comments and non-colour strings', () => {
    expect(rawColoursInJs('const x = 1 // #fff')).toEqual([])
    expect(rawColoursInJs('/* "#fff" */ const x = 1')).toEqual([])
    expect(rawColoursInJs("const x = 'var(--ink)'")).toEqual([])
    expect(rawColoursInJs("const u = 'http://example.com/#anchor'")).toEqual([])
  })
})
