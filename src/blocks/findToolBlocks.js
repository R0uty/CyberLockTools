import { ensureSyntaxTree, syntaxTree } from '@codemirror/language'
import { parseInfo } from './blockFormat'

// How long one call may spend finishing the Markdown parse before it uses what is parsed so far.
const PARSE_BUDGET_MS = 50

// Closed, top-level `tool:<slug>` fences. Fences nested in lists or quotes carry
// line prefixes in their body, so rewriting them would break the note; they stay
// plain code. The body is the text of the lines strictly between the fence lines,
// joined with "\n", with no trailing newline.
export function findToolBlocks(state) {
  const { doc } = state
  const tree = ensureSyntaxTree(state, doc.length, PARSE_BUDGET_MS) ?? syntaxTree(state)
  const blocks = []
  for (let node = tree.topNode.firstChild; node; node = node.nextSibling) {
    if (node.name !== 'FencedCode') continue
    const info = node.getChild('CodeInfo')
    const slug = info ? parseInfo(doc.sliceString(info.from, info.to)) : null
    if (!slug) continue
    const marks = node.getChildren('CodeMark')
    const open = doc.lineAt(node.from)
    if (marks.length < 2) continue
    const close = doc.lineAt(marks[marks.length - 1].from)
    if (close.number <= open.number) continue
    const bodyFrom = Math.min(open.to + 1, close.from)
    const bodyTo = Math.max(bodyFrom, close.from - 1)
    blocks.push({
      from: open.from,
      to: close.to,
      slug,
      body: doc.sliceString(bodyFrom, bodyTo),
      bodyFrom,
      bodyTo,
    })
  }
  return blocks
}
