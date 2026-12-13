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
  it('finds every CSS named colour, compound names included', () => {
    expect(rawColoursIn('a{color:lightgray}')).toEqual(['lightgray'])
    expect(rawColoursIn('a{background:rebeccapurple}')).toEqual(['rebeccapurple'])
    expect(rawColoursIn('a{border-color:darkred}')).toEqual(['darkred'])
    expect(rawColoursIn('a{color:whitesmoke}')).toEqual(['whitesmoke'])
    expect(rawColoursIn('a{color:tomato}')).toEqual(['tomato'])
  })
  it('does not flag names in font families', () => {
    expect(rawColoursIn("a{font-family: Gray Sans, 'Red Hat'}")).toEqual([])
  })
  it('finds color() and hex in different forms', () => {
    expect(rawColoursIn('a{color:color(srgb 1 0 0)}')).toEqual(['color('])
    expect(rawColoursIn('a{color:#FFF}')).toEqual(['#FFF'])
    expect(rawColoursIn('a{color:#ffffff80}')).toEqual(['#ffffff80'])
  })
  it('looks inside url() bodies but not at fragment ids', () => {
    expect(rawColoursIn("a{background:url(\"data:image/svg+xml,%3Csvg fill='%23ff0000'/%3E\")}")).toEqual(['%23ff0000'])
    expect(rawColoursIn("a{background:url(\"data:image/svg+xml,<svg fill='#abc'/>\")}")).toEqual(['#abc'])
    expect(rawColoursIn('a{filter:url(#blur)}')).toEqual([])
    expect(rawColoursIn('a{background:url(img.png)}')).toEqual([])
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
  it('survives JSX text apostrophes and regex literals', () => {
    expect(rawColoursInJs("const a = <p>Don't do it</p>; const b = <div style={{color:'#fff'}}/>")).toEqual(['#fff'])
    expect(rawColoursInJs("const r = /['\"]/g; const x = '#fff'")).toEqual(['#fff'])
  })
  it('finds JSX attribute strings, nested templates and uppercase hex', () => {
    expect(rawColoursInJs('const a = <rect fill="#FFF" />')).toEqual(['#FFF'])
    expect(rawColoursInJs('const s = `${b ? `#fff` : \'z\'}`')).toEqual(['#fff'])
    expect(rawColoursInJs("const s = '#ffffff80'")).toEqual(['#ffffff80'])
  })
  it('ignores comments and non-colour strings', () => {
    expect(rawColoursInJs('const x = 1 // #fff')).toEqual([])
    expect(rawColoursInJs('/* "#fff" */ const x = 1')).toEqual([])
    expect(rawColoursInJs("const x = 'var(--ink)'")).toEqual([])
    expect(rawColoursInJs("const u = 'http://example.com/#anchor'")).toEqual([])
  })
})
