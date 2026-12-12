import { lazy } from 'react'
import { buildToolComponentsFromModules } from '../data/toolRegistry'

const TOOL_MODULE_LOADERS = import.meta.glob('../tools/*.jsx')

export const TOOL_COMPONENTS = buildToolComponentsFromModules(TOOL_MODULE_LOADERS, (moduleLoader) => lazy(moduleLoader))
