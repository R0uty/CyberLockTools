import { useContext, useEffect } from 'react'
import { SeoContext } from './seoContext'

const BRAND_NAME = 'Rootbook'

// Legacy pages and tools still pass the old brand in their titles; show Rootbook instead.
const OLD_BRAND = /R0uty(?:'|&apos;|&#39;|&#x27;|’|&rsquo;)s Cyber Lab/gi

export function rebrand(text) {
  return typeof text === 'string' ? text.replace(OLD_BRAND, BRAND_NAME) : text
}

export function pageTitle(title) {
  const clean = rebrand(title)
  if (!clean) return BRAND_NAME
  return clean.includes(BRAND_NAME) ? clean : `${clean} - ${BRAND_NAME}`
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

    upsertMeta('name', 'description', rebrand(description) ?? '')

    if (keywords) upsertMeta('name', 'keywords', rebrand(keywords))
  }, [enabled, title, description, keywords])
}
