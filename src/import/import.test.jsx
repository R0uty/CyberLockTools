/* @vitest-environment jsdom */
import React from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, configure, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import Shell from '../shell/Shell.jsx'
import { IDBFactory } from 'fake-indexeddb'
import { EditorState } from '@codemirror/state'
import { ensureSyntaxTree } from '@codemirror/language'
import { markdown, markdownLanguage } from '@codemirror/lang-markdown'
import { findToolBlocks } from '../blocks/findToolBlocks.js'
import { createMemoryStore } from '../vault/store.js'
import { createIndexedDbStore, openVaultStore } from '../vault/indexedDbStore.js'
import { prepareLock } from '../vault/lockLifecycle.js'
import { parseLinks } from '../vault/links.js'
import { createNote, parseFrontmatter } from '../vault/note.js'
import { engagementTemplate, findEngagements } from '../vault/engagement.js'
import { imageNamesIn } from '../vault/images.js'
import { buildMarkdownExport, exportEntries } from '../export/markdownExport.js'
import { buildReport } from '../report/buildReport.js'
import { renderPreview } from '../shell/previewHtml.js'
import { readFolder } from './markdownFolder.js'
import { parseScan, readScan } from './scanFile.js'
import { importFolder, importScan } from './store.js'
import { escapeText, fence, htmlToMarkdown, inlineCode } from './text.js'

configure({ asyncUtilTimeout: 5000 })
afterEach(cleanup)

const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3, 4, 5, 6, 7, 8, 9])
// jsdom's File has no arrayBuffer() or text() in some versions, so these are Node's.
const entry = (path, data = '') => {
  const file = new File([data], path.split('/').pop())
  const bytes = typeof data === 'string' ? new TextEncoder().encode(data) : data
  file.arrayBuffer = async () => bytes.slice().buffer
  file.text = async () => new TextDecoder().decode(bytes)
  file.slice = (a, b) => ({ arrayBuffer: async () => bytes.slice(a, b).buffer })
  Object.defineProperty(file, 'webkitRelativePath', { value: path })
  return { path, file }
}

describe('readFolder', () => {
  it('keeps folders and text, and skips what it cannot use', async () => {
    const found = await readFolder([
      entry('Work/Recon/Hosts.md', '\ufeff---\ntags: [a]\n---\r\nSee [[Plan]]\r\n'),
      entry('Work/Plan.markdown', 'plan'),
      entry('Work/.obsidian/app.json', '{}'),
      entry('Work/.trash/Old.md', 'old'),
      entry('Work/scope.pdf', '%PDF'),
      entry('Work/bad.md', new Uint8Array([0xff, 0xfe, 0x41, 0])),
      entry('Work/unused.png', PNG),
    ])
    expect(found.name).toBe('Work')
    expect(found.notes.map((n) => [n.path, n.body])).toEqual([
      ['Plan.md', 'plan'],
      ['Recon/Hosts.md', '---\ntags: [a]\n---\nSee [[Plan]]\n'],
    ])
    expect(found.renamed).toBe(0)
    expect(found.skipped).toEqual([
      { path: 'bad.md', reason: 'not UTF-8 text' },
      { path: 'scope.pdf', reason: 'not a note or an image' },
      { path: 'unused.png', reason: 'no note shows it' },
    ])
  })

  it('cleans names, and numbers those that then clash', async () => {
    const found = await readFolder([entry('W/a.md'), entry('W/A.md'), entry('W/what?.md'), entry('W/x/C#.md')])
    expect(found.notes.map((n) => n.path)).toEqual(['A.md', 'a 2.md', 'what-.md', 'x/C-.md'])
    expect(found.renamed).toBe(3)
  })

  it('never lets a path climb out, and says when there are no notes', async () => {
    const found = await readFolder([entry('W/ok.md'), entry('W/x\\y.md')])
    expect(found.notes.map((n) => n.path)).toEqual(['ok.md', 'x-y.md'])
    await expect(readFolder([entry('W/a.txt')])).rejects.toThrow('no Markdown files')
  })
})

describe('importFolder', () => {
  const run = async (files) => {
    const store = createMemoryStore()
    const result = await importFolder(store, await readFolder(files))
    const notes = await store.listNotes(result.vault.id)
    return { store, result, body: Object.fromEntries(notes.map((n) => [n.path, n.body])) }
  }

  it('brings images along from every kind of link, once each', async () => {
    const { store, result, body } = await run([
      entry('W/sub/n.md', [
        '![[shot one.png]] ![[shot one.png|300]] ![[shot one.png|Login page]]',
        '![a](../img/b%20c.png "t") ![](<../img/b c.png>) ![z](img/b%20c.png)',
        '[![in](../img/b%20c.png)](https://x.test)',
      ].join('\n')),
      entry('W/files/shot one.png', PNG),
      entry('W/img/b c.png', PNG),
    ])
    const names = await store.listImageNames(result.vault.id)
    expect(names).toHaveLength(2)
    expect([...imageNamesIn(body['sub/n.md'])].sort()).toEqual([...names].sort())
    const shown = body['sub/n.md'].replace(/attachments\/img-[0-9a-f]{32}\.png/g, 'IMG')
    expect(shown).toBe('![shot one](IMG) ![shot one](IMG) ![Login page](IMG)\n![a](IMG) ![b c](IMG) ![z](IMG)\n[![in](IMG)](https://x.test)')
  })

  it('leaves code, remote, missing and unusable images as written', async () => {
    const text = '`![[a.png]]`\n```\n![[a.png]]\n```\n![r](https://x.test/a.png) ![[gone.png]] ![[v.svg]] ![[Other note]]\n'
    const files = [entry('W/n.md', text), entry('W/a.png', PNG), entry('W/v.svg', '<svg/>')]
    const found = await readFolder(files)
    expect(found.missing).toBe(1)
    expect(found.skipped).toEqual([
      { path: 'a.png', reason: 'no note shows it' },
      { path: 'v.svg', reason: 'not a PNG, JPEG, GIF or WebP image' },
    ])
    expect((await run(files)).body['n.md']).toBe(text)
  })

  it('reads back a Rootbook export', async () => {
    const name = `img-${'a'.repeat(32)}.png`
    const notes = [
      { path: 'Deep/er/n.md', body: `![s](attachments/${name}) [[Plan]]`, updatedAt: '2026-01-01T00:00:00Z' },
      { path: 'Plan.md', body: 'p', updatedAt: '2026-01-01T00:00:00Z' },
    ]
    expect(buildMarkdownExport(notes, new Date(), [{ name, data: PNG }]).length).toBeGreaterThan(0)
    const files = exportEntries(notes).map((e) => entry(e.name, e.data))
    const { store, result, body } = await run([...files, entry(`${files[0].path.split('/')[0]}/attachments/${name}`, PNG)])
    expect(body['Plan.md']).toBe('p')
    expect(body['Deep/er/n.md']).toMatch(/^!\[s\]\(attachments\/img-[0-9a-f]{32}\.png\) \[\[Plan\]\]$/)
    expect(await store.listImageNames(result.vault.id)).toHaveLength(1)
  })

  it('counts what would not save, and picks a free vault name', async () => {
    const store = createMemoryStore()
    await store.createVault({ name: 'W', kind: 'personal' })
    const found = await readFolder([entry('W/n.md', '![[a.png]]'), entry('W/a.png', PNG)])
    store.putImage = async () => { throw new Error('full') }
    const result = await importFolder(store, found)
    expect(result).toMatchObject({ notes: 1, images: 0, failed: 1, vault: { name: 'W 2' } })
    expect((await store.listNotes(result.vault.id))[0].body).toBe('![[a.png]]')
  })
})

const NMAP = `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE nmaprun>
<?xml-stylesheet href="file:///usr/share/nmap/nmap.xsl" type="text/xsl"?>
<nmaprun scanner="nmap" args="nmap -sV -sC -oX scan.xml 10.0.0.0/29" start="1798200000" startstr="Fri Dec 25 12:00:00 2026" version="7.95">
<host><status state="up" reason="syn-ack"/><address addr="10.0.0.5" addrtype="ipv4"/><address addr="00:11:22:33:44:55" addrtype="mac" vendor="Acme"/>
<hostnames><hostname name="web.acme.test" type="PTR"/></hostnames>
<ports><extraports state="closed" count="997"/>
<port protocol="tcp" portid="22"><state state="open"/><service name="ssh" product="OpenSSH" version="9.6" extrainfo="protocol 2.0"/></port>
<port protocol="tcp" portid="443"><state state="open"/><service name="http" tunnel="ssl" product="evil | [[Plan]] &lt;img src=x&gt;"/><script id="http-title" output="Site&#xa;&#96;&#96;&#96;tool:hash&#xa;x: 1&#xa;&#96;&#96;&#96;"/></port>
<port protocol="tcp" portid="80"><state state="closed"/></port></ports>
<os><osmatch name="Linux 6.X" accuracy="98"/></os></host>
<host><status state="up"/><address addr="10.0.0.6" addrtype="ipv4"/></host>
<host><status state="down"/><address addr="10.0.0.7" addrtype="ipv4"/></host>
<runstats><finished time="1798200100" timestr="Fri Dec 25 12:01:40 2026"/></runstats></nmaprun>`

describe('Nmap', () => {
  it('makes one note with a section per host', () => {
    const { notes, summary } = parseScan(NMAP)
    expect(summary).toContain('2 hosts up, 2 open ports')
    expect(notes[0].name).toMatch(/^Nmap scan 2026-12-2[56]$/)
    const { body } = notes[0]
    expect(body).toContain('- Command: `nmap -sV -sC -oX scan.xml 10.0.0.0/29`')
    expect(body).toContain('## 10.0.0.5\n\n- Names: web.acme.test\n- MAC: 00:11:22:33:44:55 Acme\n- Likely system: Linux 6.X')
    expect(body).toContain('| 22/tcp | open | ssh | OpenSSH 9.6 (protocol 2.0) |')
    expect(body).toContain('| 443/tcp | open | ssl/http |')
    expect(body).not.toContain('80/tcp')
    expect(body).toContain('## Up, with no open ports found\n\n- 10.0.0.6')
    expect(body).not.toContain('10.0.0.7')
  })

  it('shows hostile banners as text', () => {
    const { body } = parseScan(NMAP).notes[0]
    expect(body).toContain('````\nSite\n```tool:hash')
    const doc = new DOMParser().parseFromString(renderPreview(body), 'text/html')
    expect(doc.querySelector('img')).toBeNull()
    expect(doc.querySelectorAll('table tr')).toHaveLength(3)
    expect(doc.querySelector('table').textContent).toContain('evil | [ [Plan]] <img src=x>')
    expect(doc.querySelector('table a')).toBeNull()
  })
})

const issue = ({ type = 1, name = 'SQL injection', sev = 'High', loc = '/login [user parameter]', host = 'https://acme.test', extra = '' } = {}) =>
  `<issue><serialNumber>1</serialNumber><type>${type}</type><name><![CDATA[${name}]]></name><host ip="10.0.0.5">${host}</host><path><![CDATA[/login]]></path><location><![CDATA[${loc}]]></location><severity>${sev}</severity><confidence>Certain</confidence>${extra}</issue>`
const DETAIL = `<issueBackground><![CDATA[<p>SQL injection arises when <b>input</b> is trusted.</p><ul><li>Read data</li><li>Write *data*</li></ul><script>alert(1)</script>]]></issueBackground>
<remediationBackground><![CDATA[<p>Use parameterised queries.</p>]]></remediationBackground>
<references><![CDATA[<ul><li><a href="https://portswigger.net/x">Academy</a></li></ul>]]></references>
<requestresponse><request method="POST" base64="true"><![CDATA[${btoa('POST /login HTTP/1.1\r\nCookie: s=1\r\n\r\nuser=a')}]]></request><response base64="true"><![CDATA[${btoa(`HTTP/1.1 200 OK\r\n\r\n${'x'.repeat(5000)}`)}]]></response></requestresponse>`
const burp = (...issues) => `<?xml version="1.0"?>\n<!DOCTYPE issues [\n<!ELEMENT issues (issue*)>\n<!ATTLIST issues burpVersion CDATA "">\n]>\n<issues burpVersion="2026.1" exportTime="now">${issues.join('')}</issues>`

describe('Burp', () => {
  it('makes one finding per type, most severe first', () => {
    const scan = parseScan(burp(
      issue({ type: 2, name: 'Cookie without flag', sev: 'Information', loc: '/' }),
      issue({ extra: DETAIL }),
      issue({ loc: '/search [q parameter]', sev: 'Medium' }),
      issue({ type: 3, name: 'Noise', sev: 'False positive' }),
    ))
    expect(scan.notes.map((n) => [n.name, n.severity])).toEqual([['SQL injection', 'high'], ['Cookie without flag', 'info']])
    expect(scan.leftOut).toContain('1 issue marked as false positive')
    expect(scan.warning).toContain('session cookies')
    const { data, content, error } = parseFrontmatter(scan.notes[0].body)
    expect(error).toBeNull()
    expect(data).toEqual({ type: 'finding', severity: 'high', status: 'open', affected: 'https://acme.test', cvss: '' })
    expect(content).toContain('## Description\n\nSQL injection arises when input is trusted.\n\n- Read data\n- Write \\*data\\*')
    expect(content).not.toContain('alert(1)')
    expect(content).toContain('- `https://acme.test/login [user parameter]`\n- `https://acme.test/search [q parameter]`')
    expect(content).toContain('```\nPOST /login HTTP/1.1\nCookie: s=1\n\nuser=a\n```')
    expect(content).toMatch(/… \d+ more characters left out/)
    expect(content).toContain('- Academy (<https://portswigger.net/x>)')
  })

  it('shows up in the client report', async () => {
    const store = createMemoryStore()
    const v = await store.createVault({ name: 'v', kind: 'engagement' })
    const eng = await store.putNote(createNote({ vaultId: v.id, path: 'Acme/Engagement.md', body: engagementTemplate({ client: 'Acme', date: new Date() }) }))
    await store.putNote(createNote({ vaultId: v.id, path: 'Acme/SQL injection.md', body: 'mine' }))
    const { notes, failed } = await importScan(store, v.id, 'Acme', parseScan(burp(issue({ extra: DETAIL }))))
    expect(failed).toBe(0)
    expect(notes[0].path).toBe('Acme/SQL injection 2.md')
    const report = buildReport({ engagement: findEngagements([eng])[0], notes: await store.listNotes(v.id) })
    expect(JSON.stringify(report)).toContain('SQL injection arises when')
  })
})

it('nothing in a scan becomes a tool block or a wiki link', () => {
  const { body } = parseScan(NMAP).notes[0]
  const state = EditorState.create({ doc: body, extensions: [markdown({ base: markdownLanguage })] })
  ensureSyntaxTree(state, body.length, 5000)
  expect(findToolBlocks(state)).toEqual([])
  expect(parseLinks(body)).toEqual([])
  const eng = createNote({ vaultId: 'v', path: 'A/Engagement.md', body: engagementTemplate({ client: 'A', date: new Date() }) })
  const finding = createNote({ vaultId: 'v', path: 'A/F.md', body: `---\ntype: finding\nseverity: low\n---\n## Evidence\n\n${body.replace(/^## .*$/gm, '')}` })
  const report = JSON.stringify(buildReport({ engagement: findEngagements([eng])[0], notes: [eng, finding] }))
  expect(report).toContain('tool:hash')
  expect(report).not.toContain('**Tool:')
})

it('links lead exactly where the scan said', () => {
  const url = 'https://owasp.org/SQL_Injection_(x)?a=1&b=*c*'
  const md = htmlToMarkdown(`<p>See <a href="${url}">the_guide</a>, <a href="${url}">${url}</a> or ${url}.</p>`)
  const doc = new DOMParser().parseFromString(renderPreview(md), 'text/html')
  expect([...doc.querySelectorAll('a')].map((a) => a.getAttribute('href'))).toEqual([url, url, url])
  expect(doc.body.textContent.trim()).toBe(`See the_guide (${url}), ${url} or ${url}.`)
  const eng = createNote({ vaultId: 'v', path: 'A/Engagement.md', body: engagementTemplate({ client: 'A', date: new Date() }) })
  const finding = createNote({ vaultId: 'v', path: 'A/F.md', body: `---\ntype: finding\nseverity: low\n---\n## References\n\n${md}` })
  const report = buildReport({ engagement: findEngagements([eng])[0], notes: [eng, finding] })
  expect(report.warnings.filter((w) => /HTML/.test(w.text))).toEqual([])
  expect(report.markdown).toContain(`<${url}>`)
})

it('reads a report about XXE, whose request declares an entity', () => {
  const payload = '<!DOCTYPE x [<!ENTITY a SYSTEM "file:///etc/passwd">]><x>&a;</x>'
  const { notes } = parseScan(burp(issue({ extra: `<requestresponse><request base64="false"><![CDATA[${payload}]]></request></requestresponse>` })))
  expect(notes[0].body).toContain(payload)
})

it('imports into a locked vault: sealed, readable, and past a name a damaged note holds', async () => {
  const options = { dbName: `i-${crypto.randomUUID()}`, indexedDB: new IDBFactory() }
  const plain = await createIndexedDbStore(options)
  await (await prepareLock(plain, 'correct horse battery staple', { iterations: 1000 })).commit()
  const store = await (await openVaultStore(options)).unlock('correct horse battery staple', 'passphrase')
  const files = Array.from({ length: 300 }, (_, i) => entry(`W/n${i}.md`, `SECRET-${i} ![[a.png]]`))
  const { vault, notes, failed } = await importFolder(store, await readFolder([...files, entry('W/a.png', PNG)]))
  expect([notes, failed]).toEqual([300, 0])
  expect((await store.listNotes(vault.id)).filter((n) => /^SECRET-\d+ !\[a\]\(attachments/.test(n.body))).toHaveLength(300)
  const raw = await new Promise((resolve) => {
    const all = store._db.transaction('notes').objectStore('notes').getAll()
    all.onsuccess = () => resolve(all.result)
  })
  expect(raw).toHaveLength(300)
  expect(raw.some((rec) => JSON.stringify(rec).includes('SECRET') || 'body' in rec || 'path' in rec)).toBe(false)
  // A damaged note is missing from the list but still owns its path.
  const list = store.listNotes
  store.listNotes = async (id) => (await list(id)).filter((n) => n.path !== 'n1.md')
  const added = await importScan(store, vault.id, '', { notes: [{ name: 'n1', body: 'x' }] })
  expect(added.notes[0].path).toBe('n1 2.md')
})

describe('scan files that cannot be read', () => {
  it.each([
    ['<!DOCTYPE x [<!ENTITY a "b">]><nmaprun/>', 'declares XML entities'],
    ['<nmaprun args="x"><host>', 'Did the scan finish?'],
    ['<issues><issue>', 'Export it again'],
    ['<items></items>', 'saved requests'],
    ['<svg></svg>', 'not an Nmap XML file'],
    ['Nmap 7.95 scan initiated', 'not an Nmap XML file'],
    ['<issues></issues>', 'no issues'],
  ])('%s', (text, message) => expect(() => parseScan(text)).toThrow(message))
  it('refuses huge files', async () => {
    await expect(readScan({ size: 101 * 1024 * 1024 })).rejects.toThrow('too large')
  })
})

describe('text', () => {
  it('escapes what would start markup', () => {
    expect(escapeText('- [[a]] | `b`\n# c')).toBe('\\- \\[ \\[a\\]\\] \\| \\`b\\` \\# c')
    expect(escapeText('1. x\u202e\u0007')).toBe('1\\. x')
    expect(inlineCode('a`b|c')).toBe('``a`b|c``')
    expect(inlineCode('')).toBe('')
    expect(fence('a\n````\n')).toBe('`````\na\n````\n`````')
  })
  it('reduces HTML to text', () => {
    expect(htmlToMarkdown('[<b>[a]]</b>')).toBe('\\[ \\[a\\]\\]')
    expect(htmlToMarkdown('<p>a<br>= b</p><pre>x\n- y</pre><p>see <code>z*</code> <img src=x onerror=1></p>')).toBe('a\n\\= b\n\n```\nx\n- y\n```\n\nsee `z*`')
  })
})

describe('the import dialog', () => {
  const open = async () => {
    const store = createMemoryStore()
    const v = await store.createVault({ name: 'acme', kind: 'personal' })
    await store.putNote(createNote({ vaultId: v.id, path: 'Acme/Engagement.md', body: engagementTemplate({ client: 'Acme', date: new Date() }) }))
    render(<Shell store={store} storageKind="indexeddb" />)
    await screen.findByRole('treeitem', { name: 'Acme' })
    fireEvent.click(screen.getByRole('button', { name: 'Import…' }))
    await screen.findByRole('dialog', { name: 'Import' })
    return { store, v }
  }
  const choose = async (label, files) => fireEvent.change(await screen.findByLabelText(label), { target: { files } })

  it('shows what is in a folder, then opens it as a new vault', async () => {
    const { store } = await open()
    await choose(/^Folder of Markdown/, [entry('Notes/Hello.md', 'hi').file, entry('Notes/x.pdf').file])
    await screen.findByText('1 note and 0 images, into a new vault named “Notes”.')
    expect(await store.listVaults()).toHaveLength(1)
    fireEvent.click(screen.getByRole('button', { name: 'Import' }))
    await screen.findByText('Imported 1 note and 0 images into “Notes”.')
    await screen.findByRole('treeitem', { name: 'Hello' })
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Close' }))
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('puts a scan in the engagement, and opens it', async () => {
    const { store, v } = await open()
    await choose(/^Scan file/, [entry('scan.xml', NMAP).file])
    expect((await screen.findByLabelText('Put into')).value).toBe('Acme')
    fireEvent.click(screen.getByRole('button', { name: 'Import' }))
    await screen.findByText('Added 1 note.')
    expect((await store.listNotes(v.id)).map((n) => n.path)[1]).toMatch(/^Acme\/Nmap scan/)
    await waitFor(() => expect(screen.getByLabelText('Note name').value).toMatch(/^Nmap scan/))
  })

  it('says what is wrong with a file, and saves nothing', async () => {
    const { store, v } = await open()
    const put = vi.spyOn(store, 'putNote')
    await choose(/^Scan file/, [entry('scan.xml', '<nmaprun>').file])
    await screen.findByText(/Did the scan finish/)
    expect(screen.getByLabelText(/^Scan file/).value).toBe('')
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }))
    expect(put).not.toHaveBeenCalled()
    expect(await store.listNotes(v.id)).toHaveLength(1)
  })
})
