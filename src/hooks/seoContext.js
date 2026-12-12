import { createContext } from 'react'

// When `enabled` is false, useSEO leaves the page title and meta tags alone.
export const SeoContext = createContext({ enabled: true })
