import { analyzeRegexInWorker } from '../../utils/regexEngine.js'

// The page's limits. analyzeRegexInWorker falls back to the synchronous engine itself when there is
// no Worker, and otherwise stops a runaway pattern after the timeout.
const MAX_INPUT_LENGTH = 20000
const MAX_MATCHES = 2000

function format({ matches, replacedText, limitReached }, replacement) {
  const sections = [
    ['Matches', ...(matches.length ? matches.map((m) => `${m.index}: ${m.full}`) : ['No matches'])].join('\n'),
  ]
  if (replacement !== '') sections.push(`Replaced\n${replacedText}`)
  if (limitReached) sections.push('Match limit reached')
  return sections.join('\n\n')
}

export default {
  slug: 'regex',
  fields: [
    { name: 'pattern', label: 'Regex Pattern', kind: 'textarea' },
    { name: 'g', label: 'Global (g) - Find all matches', kind: 'checkbox' },
    { name: 'i', label: 'Case-insensitive (i)', kind: 'checkbox' },
    { name: 'm', label: 'Multiline (m)', kind: 'checkbox' },
    { name: 's', label: 'Dotall (s) - . matches newlines', kind: 'checkbox' },
    { name: 'testString', label: 'Test String', kind: 'textarea' },
    { name: 'replacement', label: 'Replacement String', kind: 'text' },
  ],
  defaults: { pattern: '', g: true, i: false, m: true, s: false, testString: '', replacement: '' },
  async run({ pattern, g, i, m, s, testString, replacement }) {
    const source = String(pattern)
    const text = String(testString)
    const replace = String(replacement)
    if (!source || !text.trim()) return { output: '' }
    let result
    try {
      result = await analyzeRegexInWorker(
        {
          pattern: source,
          testString: text,
          flags: { g: Boolean(g), i: Boolean(i), m: Boolean(m), s: Boolean(s) },
          replacement: replace,
          maxInputLength: MAX_INPUT_LENGTH,
          maxMatches: MAX_MATCHES,
        },
        { timeoutMs: 450 },
      )
    } catch (err) {
      // e.g. a blocked Worker constructor
      return { error: `Regex failed: ${err?.message ?? err}` }
    }
    if (result.error) return { error: result.error }
    return { output: format(result, replace) }
  },
}
