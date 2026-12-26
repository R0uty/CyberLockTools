// The browser half of the passkey test. Stores nothing in the browser: the real app will live
// at this address.
const byId = (id) => document.getElementById(id)
const device = byId('device')
const noWarning = byId('no-warning')
const buttons = [byId('create'), byId('sign-in')]
let busy = false
let createdHere = false

const encode = (buffer) => btoa(String.fromCharCode(...new Uint8Array(buffer))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
const decode = (text) => Uint8Array.from(atob(text.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0))

async function post(path, body = {}) {
  const response = await fetch(path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
  const value = await response.json()
  if (!response.ok) throw new Error(`Server: ${value.error}`)
  return value
}

const say = (text, kind = '') => {
  byId('status').textContent = text
  byId('status').className = kind
}

const cell = (text, className = '') => {
  const td = document.createElement('td')
  td.textContent = text
  td.className = className
  return td
}

async function showResults() {
  const list = await (await fetch('/results')).json()
  byId('results').replaceChildren(...list.toReversed().map((r) => {
    const row = document.createElement('tr')
    const good = r.ok && r.noWarning
    const verdict = !r.ok ? 'Failed' : r.noWarning ? 'Worked' : 'Does not count'
    row.title = `${r.at}, ${r.browser}`
    row.append(cell(r.device), cell(r.action), cell(verdict, good ? 'good' : 'bad'), cell(r.ok && !r.noWarning ? 'Certificate warning not ruled out' : r.detail))
    return row
  }))
}

const usable = window.isSecureContext && 'PublicKeyCredential' in window
const refresh = () => {
  for (const button of buttons) button.disabled = busy || !usable || !device.value.trim()
}

function showChecks() {
  const checks = [
    [window.isSecureContext, 'Secure connection'],
    ['PublicKeyCredential' in window, 'This browser supports passkeys'],
  ]
  byId('checks').replaceChildren(...checks.map(([ok, label]) => {
    const item = document.createElement('li')
    item.className = ok ? 'good' : 'bad'
    item.textContent = `${ok ? 'Yes' : 'No'}: ${label}`
    return item
  }))
}

async function createPasskey() {
  const options = await post('/passkey/create/options')
  const made = await navigator.credentials.create({
    publicKey: { ...options, challenge: decode(options.challenge), user: { ...options.user, id: decode(options.user.id) } },
  })
  const { response } = made
  const publicKey = response.getPublicKey()
  if (!publicKey) throw new Error('the browser could not read the new key')
  return post('/passkey/create', {
    ...who(),
    id: made.id,
    attachment: made.authenticatorAttachment,
    clientData: encode(response.clientDataJSON),
    authenticatorData: encode(response.getAuthenticatorData()),
    publicKey: encode(publicKey),
    alg: response.getPublicKeyAlgorithm(),
  })
}

async function signIn() {
  const options = await post('/passkey/sign-in/options')
  const { id, response, authenticatorAttachment } = await navigator.credentials.get({ publicKey: { ...options, challenge: decode(options.challenge) } })
  return post('/passkey/sign-in', {
    ...who(),
    id,
    attachment: authenticatorAttachment,
    clientData: encode(response.clientDataJSON),
    authenticatorData: encode(response.authenticatorData),
    signature: encode(response.signature),
  })
}

const who = () => ({ device: device.value, noWarning: noWarning.checked, reopened: !createdHere })

async function run(action, work, done) {
  busy = true
  refresh()
  say('Waiting for your device…')
  try {
    const result = await work()
    if (result.ok && action === 'create') createdHere = true
    say(result.ok ? `${done} (${result.detail})` : `The server refused it: ${result.detail}`, result.ok ? 'good' : 'bad')
  } catch (err) {
    const error = `${err?.name ?? 'Error'}: ${err?.message ?? err}`
    say(error, 'bad')
    await post('/failed', { ...who(), action, error }).catch(() => {})
  }
  busy = false
  refresh()
  await showResults().catch(() => {})
}

byId('create').addEventListener('click', () => run('create', createPasskey, 'Passkey created'))
byId('sign-in').addEventListener('click', () => run('sign in', signIn, 'Signed in'))
device.addEventListener('input', refresh)
showChecks()
refresh()
showResults().catch(() => say('The results could not be loaded.', 'bad'))
