import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { imageNamesIn } from '../vault/images.js'

const NONE = new Map()

/**
 * Object URLs for the stored images `text` mentions. They live only in this page and are
 * revoked when the vault changes or the component goes away.
 *
 * `urlFor(name)`: the URL, null when the vault has no such image (or it will not open), or
 * undefined while it loads. `loading` is true until every image in `text` is settled.
 * `forget(name)` drops one that was deleted.
 */
export function useNoteImages(store, vaultId, text) {
  const [state, setState] = useState({ vaultId: null, urls: NONE })
  const cacheRef = useRef(null)
  // A string, so typing that leaves the images alone changes nothing below.
  const key = useMemo(() => [...imageNamesIn(text)].sort().join('\n'), [text])
  const names = useMemo(() => (key ? key.split('\n') : []), [key])

  useEffect(() => {
    const cache = new Map()
    cacheRef.current = cache
    return () => {
      cacheRef.current = null
      for (const url of cache.values()) if (url) URL.revokeObjectURL(url)
    }
  }, [store, vaultId])

  useEffect(() => {
    const cache = cacheRef.current
    if (!store || !vaultId || !cache) return
    for (const name of names) {
      if (cache.has(name)) continue
      cache.set(name, undefined)
      Promise.resolve()
        .then(() => store.getImage(vaultId, name))
        .then((image) => (image ? new Blob([image.data], { type: image.type }) : null), () => null)
        .then((blob) => {
          if (cacheRef.current !== cache) return
          cache.set(name, blob && URL.createObjectURL(blob))
          setState({ vaultId, urls: new Map(cache) })
        })
    }
  }, [store, vaultId, names])

  const forget = useCallback((name) => {
    const cache = cacheRef.current
    if (!cache?.has(name)) return
    const url = cache.get(name)
    cache.set(name, null)
    setState({ vaultId, urls: new Map(cache) })
    if (url) URL.revokeObjectURL(url)
  }, [vaultId])

  const urls = state.vaultId === vaultId ? state.urls : NONE
  const urlFor = useCallback((name) => urls.get(name), [urls])
  return { urlFor, forget, loading: Boolean(store && vaultId) && names.some((name) => urls.get(name) === undefined) }
}
