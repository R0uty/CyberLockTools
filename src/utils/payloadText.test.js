import { describe, expect, it } from 'vitest'
import { callbackHostOf, fillCallbackHost } from './payloadText'

describe('fillCallbackHost', () => {
  it('fills every placeholder and keeps $ literal', () => {
    expect(fillCallbackHost('http://{CALLBACK_HOST}/?h={CALLBACK_HOST}', ' a$&b ')).toBe('http://a$&b/?h=a$&b')
  })

  it('keeps the placeholder when no host is set', () => {
    for (const blank of ['', '  ', null, undefined]) {
      expect(fillCallbackHost('http://{CALLBACK_HOST}/', blank)).toBe('http://{CALLBACK_HOST}/')
    }
  })

  it('treats the old default, saved in existing notes, as not set', () => {
    expect(callbackHostOf('attacker.com')).toBe('')
    expect(fillCallbackHost('http://{CALLBACK_HOST}/', 'Attacker.com ')).toBe('http://{CALLBACK_HOST}/')
  })
})
