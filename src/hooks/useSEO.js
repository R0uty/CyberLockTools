import { useContext, useEffect } from 'react'
import { SeoContext } from './seoContext'

const BRAND_NAME = 'Rootbook'

function pageTitle(title) {
  if (!title) return BRAND_NAME
  return title.includes(BRAND_NAME) ? title : `${title} - ${BRAND_NAME}`
}

function upsertMeta(attribute, key, content) {
  let meta = document.querySelector(`meta[${attribute}="${key}"]`)
  if (!meta) {
    meta = document.createElement('meta')
    meta.setAttribute(attribute, key)
    document.head.appendChild(meta)
  }
  meta.content = content
}

export function useSEO({ title, description, keywords = '' }) {
  const { enabled } = useContext(SeoContext)
  useEffect(() => {
    if (!enabled) return
    const fullTitle = pageTitle(title)
    document.title = fullTitle

    const ogTitle = document.querySelector('meta[property="og:title"]')
    if (ogTitle) ogTitle.content = fullTitle

    upsertMeta('name', 'description', description ?? '')

    if (keywords) upsertMeta('name', 'keywords', keywords)
  }, [enabled, title, description, keywords])
}
