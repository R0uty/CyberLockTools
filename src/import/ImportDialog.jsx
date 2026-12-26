import React, { useEffect, useRef, useState } from 'react'
import Dialog from '../shell/Dialog.jsx'
import { readFolder } from './markdownFolder.js'
import { readScan } from './scanFile.js'
import { importFolder, importScan } from './store.js'
import '../styles/shell/import.css'

const MAX_LISTED = 200
const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`
const failedText = (n) => (n > 0 ? ` ${plural(n, 'file')} could not be saved. The browser may be out of space.` : '')

function FolderFacts({ found }) {
  const { notes, images, renamed, missing, skipped, name } = found
  return (
    <>
      <ul className="rb-import__facts">
        <li>{`${plural(notes.length, 'note')} and ${plural(images.size, 'image')}, into a new vault named “${name}”.`}</li>
        {renamed > 0 && <li>{`${plural(renamed, 'note')} will get a slightly different name, because Rootbook cannot use the old one. Links to ${renamed === 1 ? 'it' : 'them'} may stop working.`}</li>}
        {missing > 0 && <li>{`${plural(missing, 'image link')} ${missing === 1 ? 'points' : 'point'} to a file that is not in this folder. The text stays as it is.`}</li>}
        {skipped.length > 0 && <li>{`${plural(skipped.length, 'file')} will be left out.`}</li>}
      </ul>
      {skipped.length > 0 && (
        <details className="rb-import__skipped">
          <summary>Show the files left out</summary>
          <ul>
            {skipped.slice(0, MAX_LISTED).map(({ path, reason }) => <li key={path}>{`${path}: ${reason}`}</li>)}
            {skipped.length > MAX_LISTED && <li>{`and ${skipped.length - MAX_LISTED} more`}</li>}
          </ul>
        </details>
      )}
    </>
  )
}

// Choose, look at what was found, then import. `folders` are the open vault's engagement folders;
// `vault` is null when none is open, and then only a folder can be imported.
export default function ImportDialog({ store, vault, folders, defaultFolder = '', onFolderImported, onScanImported, onClose }) {
  const [found, setFound] = useState(null)
  const [target, setTarget] = useState(defaultFolder)
  const [busy, setBusy] = useState('')
  const [error, setError] = useState('')
  const [done, setDone] = useState('')
  // Once files are being stored the dialog stays, so nobody takes a half-made vault for a whole one.
  const [saving, setSaving] = useState(false)
  const liveRef = useRef(true)
  const nextRef = useRef(null)

  useEffect(() => {
    liveRef.current = true
    return () => { liveRef.current = false }
  }, [])
  useEffect(() => {
    if (found || done) nextRef.current?.focus()
  }, [found, done])

  const read = async (work) => {
    setError('')
    setBusy('Reading…')
    try {
      const result = await work()
      if (liveRef.current) setFound(result)
    } catch (err) {
      if (liveRef.current) setError(err?.message || 'Could not read that.')
    }
    if (liveRef.current) setBusy('')
  }

  const chooseFolder = (event) => {
    const files = [...event.target.files].map((file) => ({ path: file.webkitRelativePath || file.name, file }))
    // Emptied, so choosing the same files again (a finished scan, say) is noticed.
    event.target.value = ''
    if (files.length > 0) read(async () => ({ kind: 'folder', ...(await readFolder(files)) }))
  }
  const chooseScan = (event) => {
    const [file] = event.target.files
    event.target.value = ''
    if (file) read(() => readScan(file))
  }

  const runImport = async () => {
    setError('')
    setSaving(true)
    setBusy('Importing…')
    try {
      if (found.kind === 'folder') {
        const result = await importFolder(store, found, (n, total) => setBusy(`Importing ${n} of ${total}…`))
        await onFolderImported(result.vault.id)
        setDone(`Imported ${plural(result.notes, 'note')} and ${plural(result.images, 'image')} into “${result.vault.name}”.${failedText(result.failed)}`)
      } else {
        const result = await importScan(store, vault.id, target, found)
        await onScanImported(result.notes)
        setDone(`Added ${plural(result.notes.length, found.kind === 'burp' ? 'finding' : 'note')}.${failedText(result.failed)}`)
      }
    } catch (err) {
      setError(`Could not import: ${err?.message || 'unknown error'}`)
    }
    setBusy('')
    setSaving(false)
  }

  const close = () => {
    if (!saving) onClose()
  }

  let body
  if (done) {
    body = (
      <div className="rb-backup__actions">
        <button type="button" className="rb-button" onClick={close} ref={nextRef}>Close</button>
      </div>
    )
  } else if (found) {
    body = (
      <>
        {found.kind === 'folder' ? <FolderFacts found={found} /> : (
          <>
            <p className="rb-backup__hint">{found.summary}</p>
            {found.leftOut && <p className="rb-backup__hint">{found.leftOut}</p>}
            {found.warning && <p className="rb-backup__warning">{found.warning}</p>}
            {folders.length > 0 ? (
              <label className="rb-backup__field">
                <span>Put into</span>
                <select className="rb-import__target" value={target} onChange={(event) => setTarget(event.target.value)} disabled={saving}>
                  {folders.map((folder) => <option key={folder} value={folder}>{folder}</option>)}
                  <option value="">{`Top of “${vault.name}”`}</option>
                </select>
              </label>
            ) : (
              <p className="rb-backup__hint">
                {`Goes to the top of “${vault.name}”.${found.kind === 'burp' ? ' Only findings inside an engagement appear in a client report, so you may want to make a new engagement first.' : ''}`}
              </p>
            )}
          </>
        )}
        <div className="rb-backup__actions">
          <button type="button" className="rb-button rb-backup__submit" onClick={runImport} disabled={saving} ref={nextRef}>Import</button>
          <button type="button" className="rb-button" onClick={() => { setFound(null); setError('') }} disabled={saving}>Choose something else</button>
          <button type="button" className="rb-button" onClick={close} disabled={saving}>Cancel</button>
        </div>
      </>
    )
  } else {
    body = (
      <>
        <p className="rb-backup__hint">{store.kind === 'server' ? 'Files are read in this browser. What you import is saved on your home server.' : 'Files are read in this browser and never sent anywhere.'} You see what was found before anything is saved.</p>
        <label className="rb-backup__field">
          <span>Folder of Markdown notes, such as an Obsidian vault</span>
          <input type="file" webkitdirectory="" multiple onChange={chooseFolder} disabled={Boolean(busy)} />
        </label>
        {vault && (
          <label className="rb-backup__field">
            <span>Scan file: Nmap XML (-oX) or a Burp issues report in XML</span>
            <input type="file" accept=".xml,text/xml,application/xml" onChange={chooseScan} disabled={Boolean(busy)} />
          </label>
        )}
        <div className="rb-backup__actions">
          <button type="button" className="rb-button" onClick={close}>Cancel</button>
        </div>
      </>
    )
  }

  return (
    <Dialog title="Import" className="rb-import" onClose={close}>
      <p className="rb-backup__status" role="status">{done || busy}</p>
      {error && <p className="rb-error rb-backup__error" role="alert">{error}</p>}
      {body}
    </Dialog>
  )
}
