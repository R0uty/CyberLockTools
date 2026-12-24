import { FLOWS } from '../data/flowMapConfig.js'
import { closesFence, openFence } from '../vault/links.js'

const CHECKLIST = /^(\s*[-*+]\s+\[[ xX]\]\s*)(\S.*?)\s*$/

const labelCache = new Map()

// lowercased label -> stage id, for the non-start stages of a flow
function labelsOf(flowKey) {
  if (labelCache.has(flowKey)) return labelCache.get(flowKey)
  const flow = FLOWS[flowKey]
  let map = null
  if (flow) {
    const labels = new Map((flow.nodes ?? []).map((node) => [node.id, node.label]))
    map = new Map()
    for (const stage of flow.stages ?? []) {
      if (stage === 'start') continue
      const key = (labels.get(stage) ?? stage).toLowerCase()
      if (!map.has(key)) map.set(key, stage)
    }
  }
  labelCache.set(flowKey, map)
  return map
}

export function checklistItemText(lineText) {
  const m = CHECKLIST.exec(lineText)
  return m ? m[2] : null
}

export function stageAtLine(flowKey, lineText) {
  const text = checklistItemText(lineText)
  if (text === null) return null
  return labelsOf(flowKey)?.get(text.toLowerCase()) ?? null
}

export function stageLines(body, flowKey) {
  const found = new Map()
  let fence = null
  let pos = 0
  let lineNo = 0
  while (pos <= body.length) {
    const nl = body.indexOf('\n', pos)
    const end = nl === -1 ? body.length : nl
    const line = body.slice(pos, end)
    lineNo += 1
    if (fence) {
      if (closesFence(line, fence)) fence = null
    } else {
      fence = openFence(line)
      if (!fence) {
        const m = CHECKLIST.exec(line)
        const stage = m ? stageAtLine(flowKey, line) : null
        if (stage && !found.has(stage)) {
          const from = pos + m[1].length
          found.set(stage, { line: lineNo, from, to: from + m[2].length })
        }
      }
    }
    if (nl === -1) break
    pos = nl + 1
  }
  return found
}
