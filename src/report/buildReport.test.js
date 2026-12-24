import { describe, expect, it } from 'vitest'
import { Marked } from 'marked'
import { serializeBlock } from '../blocks/blockFormat.js'
import { engagementTemplate, findEngagements, findingTemplate } from '../vault/engagement.js'
import { WIKILINK } from '../vault/links.js'
import { buildReport } from './buildReport.js'

const TODAY = new Date(2026, 11, 14)
const DIR = 'Acme 2026-12'

const note = (id, path, body) => ({ id, path, body })
const finding = (id, name, front, content) =>
  note(id, `${DIR}/Findings/${name}.md`, `---\ntype: finding\n${front}---\n${content}`)

const engagementNote = note(
  'eng',
  `${DIR}/Engagement.md`,
  `---
type: engagement
client: Acme
title: Web application penetration test
tester: Jane Tester
start: 2026-12-01
end: 2026-12-12
version: '1.0'
scope:
  - https://app.acme.test
  - api.acme.test
---
## Executive summary

We tested the application.

### Key points

The login form is weak.

## Scope and approach

Grey-box testing.

## Out of scope

The production database.

## Notes

ENGAGEMENT-PRIVATE-NOTE
`,
)

const toolBlock = serializeBlock('base64', { input: { mode: 'encode', text: 'hello' }, output: 'aGVsbG8=' })

const critical = finding(
  'crit',
  'SQL injection',
  'severity: Critical\nstatus: open\ncvss: 9.8\naffected:\n  - /login\n  - /search\n',
  `## Description

The login form is injectable.

### Sub

Detail under a sub-heading.

## Evidence

${toolBlock}

## Recommendation

Use parameterised queries.
`,
)

const highVector = finding(
  'hvec',
  'Missing HSTS',
  'severity: high\nstatus: open\ncvss: CVSS:3.1/AV:N/AC:H/PR:N/UI:R/S:U/C:H/I:N/A:N\naffected: app.acme.test\n',
  '## Description\n\nNo HSTS header.\n\n## Recommendation\n\nAdd HSTS.\n',
)

const high71 = finding(
  'h71',
  'Stored XSS',
  'severity: HIGH\nstatus: fixed\ncvss: 7.1\naffected: /comments\n',
  '## Description\n\nComments run scripts.\n\n## Remediation\n\nEncode output.\n',
)

const medium = finding(
  'med',
  'IDOR',
  'severity: medium\nstatus: accepted risk\naffected: /api/orders\n',
  `## Description

Same root cause as [[SQL injection]] and [[SQL injection#Description|the injection]].
Unlike [[Self signed cert]], this is real. See [[Outside note|our runbook]] and [[Outside note]].

## Recommendation

Check ownership.

## Notes

MEDIUM-PRIVATE-NOTE
`,
)

const low = finding(
  'low',
  'Verbose errors',
  'severity: low\nstatus: open\n',
  `## Description

Errors leak stack traces.

<script>alert('LOW-SCRIPT')</script>

![shot](https://evil.example/shot.png)

## Recommendation

Hide errors.
`,
)

const falsePositive = finding(
  'fp',
  'Self signed cert',
  'severity: info\nstatus: false positive\n',
  '## Description\n\nFP-TEXT\n',
)

const urgent = finding('urg', 'Odd severity', 'severity: urgent\n', '## Description\n\nURGENT-TEXT\n\n## Recommendation\n\nFix.\n')

const broken = note(
  'brk',
  `${DIR}/Findings/Broken yaml.md`,
  '---\ntype: finding\nseverity: [oops\n---\n## Description\n\nBROKEN-TEXT\n\n## Recommendation\n\nFix.\n',
)

const outside = note('out', 'Other/Outside note.md', 'Runbook text\n')

const notes = [
  engagementNote,
  critical,
  highVector,
  high71,
  medium,
  low,
  falsePositive,
  urgent,
  broken,
  outside,
]

const build = (vault = notes) => buildReport({ engagement: findEngagements(vault)[0], notes: vault, today: TODAY })

const texts = (warnings) => warnings.map((w) => w.text)
const lexer = new Marked()

// Every html token and every image with a remote URL in `markdown`.
function offending(markdown) {
  const out = []
  lexer.walkTokens(lexer.lexer(markdown), (token) => {
    if (token.type === 'html') out.push(token.raw)
    if (token.type === 'image' && !/^\s*(data|blob):/i.test(token.href)) out.push(token.raw)
  })
  return out
}

describe('buildReport', () => {
  const report = build()

  it('orders findings by severity, CVSS and title, and leaves out false positives', () => {
    expect(report.findings.map((f) => [f.id, f.noteId])).toEqual([
      ['F-01', 'crit'],
      ['F-02', 'h71'],
      ['F-03', 'hvec'],
      ['F-04', 'med'],
      ['F-05', 'low'],
      ['F-06', 'brk'],
      ['F-07', 'urg'],
    ])
    expect(report.findings[0]).toEqual({
      id: 'F-01',
      noteId: 'crit',
      title: 'SQL injection',
      severity: 'critical',
      status: 'open',
    })
    expect(report.findings[3].status).toBe('accepted')
    expect(report.findings[6].severity).toBeNull()
    expect(report.markdown).not.toContain('FP-TEXT')
    expect(report.markdown).not.toMatch(/\| Self signed cert \||F-\d\d Self signed cert/)
  })

  it('lays out the cover, contents and summary', () => {
    const md = report.markdown
    expect(md.startsWith('# Web application penetration test — Acme\n')).toBe(true)
    expect(md).toContain('**Confidential**')
    expect(md).toContain('14 December 2026')
    expect(md).toContain('1 December 2026 – 12 December 2026')
    expect(md).toContain('Jane Tester')
    expect(md).toContain('## Contents')
    expect(md).toContain('- [Executive summary](#executive-summary)')
    expect(md).toContain('[F-01 SQL injection](#f-01-sql-injection)')
    expect(md).toContain('## Executive summary')
    expect(md).toContain('## Scope and approach')
    expect(md).toContain('- https://app.acme.test')
    expect(md).toContain('The production database.')
    expect(md).toContain('## Findings summary')
    expect(md).toContain('### F-01 SQL injection')
    expect(md).toContain('1 finding marked false positive is not included')
    for (const row of ['| Critical | 1 |', '| High | 2 |', '| Medium | 1 |', '| Low | 1 |', '| Info | 0 |', '| Unrated | 2 |']) {
      expect(md).toContain(row)
    }
    expect(md).toContain('| F-01 | SQL injection | Critical | Open | /login, /search |')
    expect(md).toContain('| F-04 | IDOR | Medium | Accepted | /api/orders |')
    expect(md).toContain('| CVSS | 9.8 |')
    expect(md).toContain('| CVSS | CVSS:3.1/AV:N/AC:H/PR:N/UI:R/S:U/C:H/I:N/A:N |')
    // Section order inside a finding follows the spec, not the note.
    const f1 = md.slice(md.indexOf('### F-01'), md.indexOf('### F-02'))
    expect(f1.indexOf('#### Description')).toBeLessThan(f1.indexOf('#### Evidence'))
    expect(f1.indexOf('#### Evidence')).toBeLessThan(f1.indexOf('#### Recommendation'))
    expect(md).toContain('#### Recommendation\n\nEncode output.')
  })

  it('keeps unrated findings and warns about them (Review Focus 1)', () => {
    expect(report.markdown).toContain('### F-06 Broken yaml')
    expect(report.markdown).toContain('### F-07 Odd severity')
    expect(report.markdown).toContain('BROKEN-TEXT')
    expect(report.markdown).toContain('URGENT-TEXT')
    expect(report.markdown).toContain('| F-07 | Odd severity | Unrated | Open |')
    expect(report.warnings).toContainEqual({ noteId: 'urg', text: '"Odd severity": no valid severity' })
    expect(report.warnings).toContainEqual({ noteId: 'brk', text: '"Broken yaml": frontmatter could not be read' })
  })

  it('leaves out unknown sections and names them (Review Focus 2)', () => {
    expect(report.markdown).not.toContain('PRIVATE-NOTE')
    expect(report.warnings).toContainEqual({
      noteId: 'eng',
      text: '"Engagement": section "Notes" is not included in the report',
    })
    expect(report.warnings).toContainEqual({
      noteId: 'med',
      text: '"IDOR": section "Notes" is not included in the report',
    })
  })

  it('rewrites links (Review Focus 3)', () => {
    const md = report.markdown
    expect(md).toContain('Same root cause as F-01 SQL injection and F-01 SQL injection.')
    expect(md).toContain('Unlike Self signed cert, this is real. See our runbook and Outside note.')
    expect(md).not.toMatch(/F-\?/)
    expect(md).not.toContain('[[')
  })

  it('renders tool blocks as labelled code (Review Focus 4)', () => {
    const md = report.markdown
    expect(md).not.toContain('tool:')
    expect(md).toContain('**Tool: Base64**')
    expect(md).toContain('```yaml\nmode: encode\ntext: hello\n```')
    expect(md).toContain('```\naGVsbG8=\n```')
  })

  it('removes raw HTML and remote images and says so', () => {
    expect(report.markdown).not.toContain('<script')
    expect(report.markdown).not.toContain('LOW-SCRIPT')
    expect(report.markdown).not.toContain('evil.example')
    expect(report.markdown).toContain('Errors leak stack traces.')
    expect(report.warnings).toContainEqual({ noteId: 'low', text: '"Verbose errors": some HTML or images were removed' })
  })

  it('shifts headings under the finding', () => {
    expect(report.markdown).toContain('##### Sub')
    expect(report.markdown).toContain('### Key points')
    expect(report.markdown).not.toMatch(/^### Sub/m)
  })

  it('names the Markdown file', () => {
    expect(report.fileName).toBe('Acme - Web application penetration test - 2026-12-14.md')
  })

  it('does not warn about a complete engagement', () => {
    const t = texts(report.warnings)
    expect(t).not.toContain('Engagement: client is missing')
    expect(t).not.toContain('Engagement: dates are missing')
    expect(t.some((w) => w.startsWith('"SQL injection"'))).toBe(false)
  })

  it('shows an impossible date as written and warns about it', () => {
    const vault = [note('e', 'Odd/Engagement.md', '---\ntype: engagement\nclient: Acme\nstart: 2026-02-31\nend: 2026-03-04\n---\n')]
    const odd = build(vault)
    expect(odd.markdown).toContain('**Dates:** 2026-02-31 – 4 March 2026')
    expect(odd.warnings).toContainEqual({ noteId: 'e', text: 'Engagement: "2026-02-31" is not a real date' })
  })

  it('names the headings that sit in a list or quote', () => {
    const vault = [
      note('e', 'N/Engagement.md', '---\ntype: engagement\nclient: Acme\nstart: 2026-12-01\n---\n'),
      note('one', 'N/Findings/One.md', '---\ntype: finding\nseverity: low\n---\n## Description\n> ### Quoted\n'),
      note('two', 'N/Findings/Two.md', '---\ntype: finding\nseverity: low\n---\n## Description\n- ### Listed\n- ## Also\n'),
    ]
    const r = build(vault)
    expect(r.warnings).toContainEqual({ noteId: 'one', text: '"One": heading "Quoted" in a list or quote keeps its level' })
    expect(r.warnings).toContainEqual({ noteId: 'two', text: '"Two": headings "Listed", "Also" in a list or quote keep their level' })
  })

  it('handles an empty engagement without throwing', () => {
    const vault = [note('e', 'Empty/Engagement.md', '---\ntype: engagement\n---\n')]
    const empty = build(vault)
    expect(texts(empty.warnings)).toEqual(
      expect.arrayContaining(['No findings in this engagement', 'Engagement: client is missing', 'Engagement: dates are missing']),
    )
    expect(empty.findings).toEqual([])
    expect(empty.markdown).toContain('**Confidential**')
    expect(empty.markdown).not.toContain('undefined')
    expect(empty.fileName).not.toContain('undefined')
    expect(empty.fileName.endsWith(' - 2026-12-14.md')).toBe(true)
  })
})

describe('buildReport edge cases', () => {
  const engagementOnly = note('e', `${DIR}/Engagement.md`, '---\ntype: engagement\nclient: Acme\nstart: 2026-12-01\n---\n')
  const one = (front, content, extra = []) => {
    const f = finding('f', 'Thing', front, content)
    return build([engagementOnly, f, ...extra])
  }

  it('warns about missing Description and Recommendation, counting blank sections as missing', () => {
    const r = one('severity: low\n', '## Description\n\n## Recommendation\n   \n')
    expect(texts(r.warnings)).toEqual(expect.arrayContaining(['"Thing": no Description', '"Thing": no Recommendation']))
    expect(r.markdown).not.toContain('#### Description')
  })

  it('uses text before the first section as the Description only when there is none', () => {
    const lead = one('severity: low\n', 'Lead text.\n\n## Recommendation\n\nFix.\n')
    expect(lead.markdown).toContain('#### Description\n\nLead text.')
    const both = one('severity: low\n', 'LEAD-TEXT\n\n## Description\n\nReal.\n\n## Recommendation\n\nFix.\n')
    expect(both.markdown).not.toContain('LEAD-TEXT')
    expect(texts(both.warnings)).toContain('"Thing": text before the first section is not included in the report')
  })

  it('matches section aliases and closing hashes', () => {
    const r = one('severity: low\n', '## Remediation ##\n\nPatch it.\n\n## Steps\n\nStep one.\n\n## Reference\n\nOWASP.\n')
    expect(r.markdown).toContain('#### Recommendation\n\nPatch it.')
    expect(r.markdown).toContain('#### Steps to reproduce\n\nStep one.')
    expect(r.markdown).toContain('#### References\n\nOWASP.')
    expect(texts(r.warnings).some((w) => w.includes('section'))).toBe(false)
  })

  it('reads the engagement Summary alias', () => {
    const e = note('e', `${DIR}/Engagement.md`, '---\ntype: engagement\nclient: Acme\nstart: 2026-12-01\n---\n## Summary ##\n\nSUM-TEXT\n')
    const r = build([e])
    expect(r.markdown).toContain('## Executive summary\n\nSUM-TEXT')
    expect(texts(r.warnings).some((w) => w.includes('section') || w.includes('executive summary'))).toBe(false)
  })

  it('uses text above an empty Description section as the Description', () => {
    const r = one('severity: low\n', 'LEAD-TEXT\n\n## Description\n\n## Recommendation\n\nFix.\n')
    expect(r.markdown).toContain('#### Description\n\nLEAD-TEXT')
    expect(texts(r.warnings)).not.toContain('"Thing": no Description')
    expect(texts(r.warnings)).not.toContain('"Thing": text before the first section is not included in the report')
  })

  it('treats a setext level-2 heading as a section boundary', () => {
    const r = one('severity: low\n', '## Description\n\nok\n\nNotes\n-----\nSETEXT-SECRET\n\n## Recommendation\n\nFix.\n')
    expect(r.markdown).not.toContain('SETEXT-SECRET')
    expect(r.markdown).toContain('#### Recommendation\n\nFix.')
    expect(texts(r.warnings)).toContain('"Thing": section "Notes" is not included in the report')
  })

  it('does not split on headings inside fenced code', () => {
    const r = one('severity: low\n', '## Description\n\n~~~\n## Notes\n# shell comment\n~~~\n\n## Recommendation\n\nFix.\n')
    expect(r.markdown).toContain('~~~\n## Notes\n# shell comment\n~~~')
    expect(texts(r.warnings).some((w) => w.includes('section'))).toBe(false)
  })

  it('treats a stray level-1 heading as a section boundary, named in a warning', () => {
    const r = one('severity: low\n', '## Description\n\n# Big\nBIG-TEXT\n\n## Recommendation\n\nFix.\n')
    expect(r.markdown).not.toContain('BIG-TEXT')
    expect(texts(r.warnings)).toContain('"Thing": section "Big" is not included in the report')
  })

  it('closes a fence left open at the end of a section', () => {
    // In the note the open fence swallows the Recommendation heading; in the report
    // it must not swallow the findings after it.
    const open = finding('a', 'Alpha', 'severity: high\n', '## Description\n\n```\nunclosed\n\n## Recommendation\n\nFix.\n')
    const next = finding('b', 'Beta', 'severity: low\n', '## Description\n\nBETA-TEXT\n')
    const r = build([engagementOnly, open, next])
    const headings = []
    lexer.walkTokens(lexer.lexer(r.markdown), (t) => t.type === 'heading' && headings.push(t.text))
    expect(headings).toContain('F-02 Beta')
    expect(r.markdown).toMatch(/unclosed\n\n## Recommendation\n\nFix.\n```\n/)
  })

  it('labels unknown tools by slug and keeps unreadable blocks as plain code', () => {
    const r = one(
      'severity: low\n',
      '## Evidence\n\n```tool:mystery\ninput: {}\noutput: ok\n```\n\n````tool:jwt\ninput: [unclosed\n````\n',
    )
    expect(r.markdown).toContain('**Tool: mystery**')
    expect(r.markdown).toContain('**Tool: JWT Debugger**')
    expect(r.markdown).toContain('input: [unclosed')
    expect(r.markdown).not.toContain('tool:')
    expect(texts(r.warnings)).toContain('"Thing": a tool block could not be read')
  })

  it('uses a fence longer than backticks in the tool output', () => {
    const block = serializeBlock('base64', { input: {}, output: 'a ``` b' })
    const r = one('severity: low\n', `## Evidence\n\n${block}\n`)
    expect(r.markdown).toContain('````\na ``` b\n````')
  })

  it('warns about invalid CVSS and shows it as written', () => {
    const r = one('severity: low\ncvss: lots\n', '## Description\n\nx\n')
    expect(r.markdown).toContain('| CVSS | lots |')
    expect(texts(r.warnings)).toContain('"Thing": CVSS "lots" is not a score or a vector')
  })

  it('escapes field values so they stay text', () => {
    const r = one('severity: low\naffected: "a | b <img src=x>"\n', '## Description\n\nx\n')
    expect(r.markdown).toContain('a \\| b \\<img src=x\\>')
    expect(offending(r.markdown)).toEqual([])
  })

  it('reports duplicate engagement notes in this folder', () => {
    const second = note('e2', `${DIR}/Zz.md`, '---\ntype: engagement\n---\n')
    const r = one('severity: low\n', '## Description\n\nx\n', [second])
    expect(r.warnings.some((w) => w.text.includes('more than one engagement note'))).toBe(true)
  })

  it('shows the start date alone when there is no end date', () => {
    const r = one('severity: low\n', 'x\n')
    expect(r.markdown).toContain('1 December 2026\\')
    expect(r.markdown).not.toContain('–')
  })

  it('takes the report date from local date parts', () => {
    const late = buildReport({
      engagement: findEngagements([engagementOnly])[0],
      notes: [engagementOnly],
      today: new Date(2027, 0, 1, 0, 30),
    })
    expect(late.markdown).toContain('1 January 2027')
    expect(late.fileName.endsWith('2027-01-01.md')).toBe(true)
  })

  it('never leaves HTML or remote images in the Markdown', () => {
    const nasty = `## Description

Inline <b>bold</b> and <span onclick="x()">span</span> and <script>INLINE-SCRIPT</script> text.

<div>
BLOCK-DIV
</div>

<!-- internal note:
  SECRET-COMMENT
-->

| a | <i>b</i> |
|---|---|
| ![z](http://remote/table.png) | c |

- item <u>u</u>
- ![li](https://remote/list.png)

> quote <em>q</em>
> ![bq](http://remote/quote.png)
> > nested <kbd>k</kbd> and <!-- NESTED-COMMENT -->

[![x](http://remote/linked.png)](http://y.example)

![ref][r]

[r]: http://remote/ref.png

<<b>script>alert(1)<</b>/script>

Local ![ok](data:image/png;base64,AAAA) stays.

Autolink <http://kept.example> stays.

\`<code>\` stays in code.
`
    const r = one('severity: low\n', nasty)
    expect(offending(r.markdown)).toEqual([])
    // A reference definition is not rendered, so its line may stay.
    const remote = ['remote/table', 'remote/list', 'remote/quote', 'remote/linked']
    for (const secret of ['SECRET-COMMENT', 'NESTED-COMMENT', 'INLINE-SCRIPT', 'BLOCK-DIV', ...remote]) {
      expect(r.markdown).not.toContain(secret)
    }
    expect(r.markdown).toContain('data:image/png;base64,AAAA')
    expect(r.markdown).toContain('<http://kept.example>')
    expect(r.markdown).toContain('`<code>`')
    expect(texts(r.warnings)).toContain('"Thing": some HTML or images were removed')
  })

  it('does not let a definition in one note turn text in another into a remote image', () => {
    const a = finding('a', 'Alpha', 'severity: high\n', '## Description\n\n![pic][r]\n')
    const b = finding('b', 'Beta', 'severity: low\n', '## Description\n\nx\n\n[r]: http://remote/def.png\n')
    const r = build([engagementOnly, a, b])
    expect(offending(r.markdown)).toEqual([])
  })

  it('keeps the report structure for hostile notes (re-lexed invariant)', () => {
    const tool = serializeBlock('base64', { input: { text: '## Notes' }, output: '## Notes\n```` x ```' })
    const hostile = {
      listFence: '## Description\n\n- item\n    ```\n## Notes\nSECRET-1\n',
      deepIndent: '## Description\n\npara\n\n        ```\n\n## Notes\nSECRET-2\n',
      htmlFence: '## Description\n\n<div>\n```\n</div>\n\n## Notes\nSECRET-3\n',
      setext: '## Description\n\nok\n\nNotes\n-----\nSECRET-4\n',
      toolNotes: `## Description\n\n${tool}\n## Notes\nSECRET-5\n`,
      tabNotes: '## Description\n\nok\n##\tNotes\nSECRET-6\n',
      htmlBlock: '## Description\n\n<div>\n\n## Notes\nSECRET-7\n</div>\n',
      nested: '## Description\n\n> # Quoted\n> ## Quoted two\n\n- ## Listed\n- item\n\n> Quoted setext\n> ===\n',
      listCode: '## Steps to reproduce\n\n1. #### Request\n   ```sh\n   # send it\n   curl x\n   ----\n   ```\n',
      nestedListFence: '## Description\n- a\n  - b\n    ```\n    code\n## Notes\nSECRET-8\n',
      contHeading: '## Description\n- a\n  - b\n\n    # Deep\n    more text\n',
      listTool: '## Description\n- step\n\n  ```tool:base64\n  input: {}\n  output: "LISTTOOLOUT"\n  ```\n',
      bqTool: '## Description\n> ```tool:base64\n> input: {}\n> output: "BQTOOLOUT"\n> ```\n',
      links:
        '## Description\n\npara\n\n        ```\n\nsee [[Crit]] here, `[[incode]]`, ![[Emb]], [[#onlyhead]], [[ ]]\n\n```\n[[infence]]\n```\n',
    }
    const crit = finding('crit', 'Crit', 'severity: critical\n', '## Description\n\nCritical.\n')
    const vault = [
      engagementOnly,
      crit,
      ...Object.entries(hostile).map(([name, body]) => finding(name, name, 'severity: high\n', body)),
      finding('last', 'Zz last', 'severity: low\n', '## Description\n\nLAST-TEXT\n'),
    ]
    const r = build(vault)
    const md = r.markdown

    for (let i = 1; i <= 8; i++) expect(md).not.toContain(`SECRET-${i}`)
    expect(md).not.toContain('tool:')
    expect(md).toContain('LISTTOOLOUT')
    expect(md).toContain('BQTOOLOUT')
    expect(md).toContain('LAST-TEXT')
    expect(md).not.toContain('](#)')
    const lastId = r.findings.at(-1).id
    expect(r.findings.at(-1).title).toBe('Zz last')
    expect(md).toContain(`[${lastId} Zz last](#${lastId.toLowerCase()}-zz-last)`)
    expect(md).toContain('see F-01 Crit here')

    // Every heading at level 4 or above is one the builder generated, or sits in a
    // list or quote whose note carries the "in a list or quote" warning.
    const generated = new Set([
      'Penetration test — Acme',
      'Contents',
      'Findings summary',
      'Findings',
      ...r.findings.map((f) => `${f.id} ${f.title}`),
      'Description',
      'Steps to reproduce',
    ])
    const high = []
    lexer.walkTokens(lexer.lexer(md), (t) => {
      if (t.type === 'heading' && t.depth <= 4) high.push(t.text)
    })
    const kept = ['Quoted', 'Quoted two', 'Listed', 'Quoted setext', 'Request', 'Deep']
    expect(high.filter((text) => !generated.has(text) && !kept.includes(text))).toEqual([])
    for (const name of ['nested', 'listCode', 'contHeading']) {
      const own = r.warnings.filter((w) => w.noteId === name).map((w) => w.text)
      expect(own.some((t) => /^".+": (heading ".+" in a list or quote keeps its level|headings ".+" in a list or quote keep their level)$/.test(t))).toBe(true)
    }
    expect(high.filter((text) => /^F-\d\d /.test(text))).toHaveLength(r.findings.length)

    // No [[link]] is left where marked reads text; code keeps its text.
    const prose = []
    lexer.walkTokens(lexer.lexer(md), (t) => {
      if (t.tokens && t.type !== 'link' && t.type !== 'image') {
        prose.push(t.tokens.map((c) => (c.type === 'codespan' ? ' ' : c.tokens ? ' ' : (c.raw ?? ''))).join(''))
      }
    })
    const left = prose.flatMap((text) => [...text.matchAll(new RegExp(WIKILINK.source, 'g'))].filter((m) => m[1].trim()))
    expect(left.map((m) => m[0])).toEqual([])
    expect(md).toContain('`[[incode]]`')
    expect(md).toContain('![[Emb]]')
    expect(md).toContain('[[infence]]')
    expect(offending(md)).toEqual([])
  })

  it('keeps code in a list intact and later findings as headings', () => {
    const a = finding(
      'a',
      'Alpha',
      'severity: critical\n',
      '## Steps to reproduce\n1. #### Request\n   ```sh\n   # send it\n   curl x\n   ----\n   ```\n## Recommendation\nfix A',
    )
    const b = finding('b', 'Beta', 'severity: high\n', '## Description\nB-TEXT\n## Recommendation\nfix B')
    const r = build([engagementOnly, a, b])
    expect(r.markdown).toContain('1. #### Request\n   ```sh\n   # send it\n   curl x\n   ----\n   ```')
    const headings = []
    lexer.walkTokens(lexer.lexer(r.markdown), (t) => t.type === 'heading' && headings.push(t.text))
    expect(headings).toContain('F-02 Beta')
    expect(r.markdown).toContain('[F-02 Beta](#f-02-beta)')
    expect(r.markdown).toContain('B-TEXT')
    expect(r.warnings).toContainEqual({ noteId: 'a', text: '"Alpha": heading "Request" in a list or quote keeps its level' })
  })

  it('renders tool blocks inside list items and quotes', () => {
    const r = one(
      'severity: low\n',
      '## Evidence\n- step\n\n  ```tool:base64\n  input:\n    text: hi\n  output: "LISTTOOLOUT"\n  ```\n\n> ```tool:base64\n> input: {}\n> output: "BQTOOLOUT"\n> ```\n',
    )
    expect(r.markdown).not.toContain('tool:')
    expect(r.markdown).toContain('- step\n\n  **Tool: Base64**\n\n  ```yaml\n  text: hi\n  ```\n\n  ```\n  LISTTOOLOUT\n  ```')
    expect(r.markdown).toContain('> **Tool: Base64**\n>\n> ```\n> BQTOOLOUT\n> ```')
  })

  it('warns when a code block is not closed', () => {
    const r = one('severity: low\n', '## Description\n\n~~~~ sh\ncode\n## Notes\nIN-CODE\n')
    expect(texts(r.warnings)).toContain('"Thing": a code block is not closed')
  })
})

describe('level-1 headings are section boundaries', () => {
  const eng = (content) =>
    note('eng', `${DIR}/Engagement.md`, `---\ntype: engagement\nclient: Acme\n---\n${content}`)
  const run = (notes) => buildReport({ engagement: findEngagements(notes)[0], notes, today: TODAY })
  const one = (content) => run([eng('## Executive summary\n\nS.\n'), finding('f', 'Thing', 'severity: low\n', content)])
  const engOnly = (content) => run([eng(content)])

  it.each([
    ['ATX', '# Notes\nSECRET-ATX\n'],
    ['setext', 'Notes\n=====\nSECRET-ATX\n'],
  ])('drops a %s H1 section inside a finding Description', (_, block) => {
    const r = one(`## Description\n\nok\n\n${block}\n## Recommendation\n\nFix.\n`)
    expect(r.markdown).not.toContain('SECRET-ATX')
    expect(r.markdown).toContain('#### Recommendation\n\nFix.')
    expect(texts(r.warnings)).toContain('"Thing": section "Notes" is not included in the report')
  })

  it.each([
    ['ATX', '# Notes\nSECRET-ATX\n'],
    ['setext', 'Notes\n=====\nSECRET-ATX\n'],
  ])('drops a %s H1 section inside the Executive summary', (_, block) => {
    const r = engOnly(`## Executive summary\n\nShown.\n\n${block}`)
    expect(r.markdown).toContain('Shown.')
    expect(r.markdown).not.toContain('SECRET-ATX')
    expect(texts(r.warnings)).toContain('"Engagement": section "Notes" is not included in the report')
  })

  it('drops an H1 section that follows finding lead text', () => {
    const r = one('LEAD\n\n# Notes\nSECRET-ATX\n\n## Description\n\n')
    expect(r.markdown).toContain('#### Description\n\nLEAD')
    expect(r.markdown).not.toContain('SECRET-ATX')
  })

  it('reads an H1 `# Description` as the Description section', () => {
    const r = one('# Description\n\nH1-DESC\n\n# Recommendation\n\nFix.\n')
    expect(r.markdown).toContain('#### Description\n\nH1-DESC')
    expect(r.markdown).toContain('#### Recommendation\n\nFix.')
    expect(texts(r.warnings)).not.toContain('"Thing": no Description')
  })

  it('does not split on an H1 inside a fence or a quote', () => {
    const r = one('## Description\n\n```\n# comment\n```\n\n> # quoted\n')
    expect(r.markdown).toContain('# comment')
    expect(texts(r.warnings).some((t) => t.includes('is not included'))).toBe(false)
  })
})

describe('fresh templates', () => {
  it('build a report with no section-not-included warning', () => {
    const engNote = note('eng', `${DIR}/Engagement.md`, engagementTemplate({ client: 'Acme', date: TODAY }))
    const fNote = note('f', `${DIR}/Findings/New finding.md`, findingTemplate())
    const notes = [engNote, fNote]
    const r = buildReport({ engagement: findEngagements(notes)[0], notes, today: TODAY })
    expect(texts(r.warnings).filter((t) => /not included/.test(t))).toEqual([])
  })
})
