import { describe, expect, it } from 'vitest'
import {
  MAX_IMAGE_BYTES, addImage, collectImages, imageMarkdown, imageNameFromHref, imageNamesIn, imageType, prefixImagePaths, restoreImage, unusedImages,
} from './images.js'
import { createMemoryStore } from './store.js'

const A = `img-${'a'.repeat(32)}.png`
const B = `img-${'b'.repeat(32)}.jpg`
const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2])

describe('image references', () => {
  it('accepts only the exact path form', () => {
    expect(imageNameFromHref(`attachments/${A}`)).toBe(A)
    for (const href of [`/attachments/${A}`, `../attachments/${A}`, `attachments/${A}?x`, 'attachments/x.png', `https://e.test/attachments/${A}`, null]) {
      expect(imageNameFromHref(href)).toBeNull()
    }
  })
  it('finds every name once and prefixes paths', () => {
    const text = `![x](attachments/${A}) \`attachments/${B}\` ![y](attachments/${A})`
    expect([...imageNamesIn(text)]).toEqual([A, B])
    expect(prefixImagePaths(`![x](attachments/${A})`, '../')).toBe(`![x](../attachments/${A})`)
  })
  it('captions pasted images by time and files by name', () => {
    const now = new Date(2026, 11, 24, 9, 5)
    expect(imageMarkdown(A, 'image.png', now)).toBe(`![Screenshot 2026-12-24 09:05](attachments/${A})`)
    expect(imageMarkdown(A, 'login [admin]_1.png', now)).toBe(`![login admin 1](attachments/${A})`)
  })
})

describe('checking images', () => {
  it('goes by the bytes', () => {
    expect(imageType(PNG)).toBe('image/png')
    expect(imageType(new Uint8Array([0xff, 0xd8, 0xff]))).toBe('image/jpeg')
    expect(imageType(new TextEncoder().encode('GIF89a'))).toBe('image/gif')
    expect(imageType(new TextEncoder().encode('RIFF1234WEBP'))).toBe('image/webp')
    expect(imageType(new TextEncoder().encode('RIFF1234WAVE'))).toBeNull()
  })
  it('stores a good image under a random name', async () => {
    const store = createMemoryStore()
    await store.createVault({ id: 'v', name: 'v', kind: 'personal' })
    const name = await addImage(store, 'v', new File([PNG], 'acme-admin.png', { type: 'image/png' }))
    expect(name).toMatch(/^img-[0-9a-f]{32}\.png$/)
    expect((await store.getImage('v', name)).type).toBe('image/png')
  })
  it('refuses SVG, a lying type and a large file', async () => {
    const store = createMemoryStore()
    await store.createVault({ id: 'v', name: 'v', kind: 'personal' })
    const svg = new File(['<svg onload="x()"/>'], 'x.png', { type: 'image/png' })
    await expect(addImage(store, 'v', svg)).rejects.toMatchObject({ code: 'IMAGE_TYPE' })
    await expect(addImage(store, 'v', { size: MAX_IMAGE_BYTES + 1 })).rejects.toMatchObject({ code: 'IMAGE_TOO_LARGE' })
    await expect(restoreImage(store, 'v', { name: '../evil.png', data: PNG })).rejects.toMatchObject({ code: 'IMAGE_TYPE' })
    await expect(restoreImage(store, 'v', { name: A, data: new Uint8Array(MAX_IMAGE_BYTES + 1) })).rejects.toMatchObject({ code: 'IMAGE_TOO_LARGE' })
    expect(await store.listImageNames('v')).toEqual([])
  })
  it('collects used images, counts missing ones and lists unused ones', async () => {
    const store = createMemoryStore()
    await store.createVault({ id: 'v', name: 'v', kind: 'personal' })
    await restoreImage(store, 'v', { name: A, data: PNG })
    const notes = [{ body: `attachments/${A} attachments/${B}` }]
    const { images, missing } = await collectImages(store, 'v', notes)
    expect(images.map((i) => i.name)).toEqual([A])
    expect(missing).toBe(1)
    expect(await unusedImages(store, 'v', notes.map((n) => n.body))).toEqual([])
    expect(await unusedImages(store, 'v', ['nothing'])).toEqual([A])
  })
})
