// The server half of a passkey check, with nothing but Node. For the test page only: the real
// sync server will use a maintained library. It needs no CBOR parser, because the page sends
// what the browser already unpacked (public key and authenticator data).
import { Buffer } from 'node:buffer'
import { constants, createHash, createPublicKey, randomBytes, verify } from 'node:crypto'

const CHALLENGE_MS = 5 * 60 * 1000
const MAX_CHALLENGES = 200
const MAX_PASSKEYS = 100
const FLAGS = { present: 0x01, verified: 0x04, syncable: 0x08, synced: 0x10 }
const ES256 = -7
const RS256 = -257

// One account for every device, as the real app will have.
const USER_ID = Buffer.from('rootbook-passkey-test').toString('base64url')

export class PasskeyError extends Error {}
const refuse = (message) => { throw new PasskeyError(message) }

const bytes = (value, name) => {
  if (typeof value !== 'string' || !/^[\w-]+$/.test(value)) refuse(`${name} is missing`)
  return Buffer.from(value, 'base64url')
}
const sha256 = (data) => createHash('sha256').update(data).digest()

export function createPasskeys({ origin, now = Date.now }) {
  const rpId = new URL(origin).hostname
  const challenges = new Map() // challenge -> { type, expires }
  const passkeys = new Map() // credential id -> { key, alg }

  const newChallenge = (type) => {
    for (const [value, { expires }] of challenges) if (expires < now()) challenges.delete(value)
    if (challenges.size >= MAX_CHALLENGES) challenges.delete(challenges.keys().next().value)
    const challenge = randomBytes(32).toString('base64url')
    challenges.set(challenge, { type, expires: now() + CHALLENGE_MS })
    return challenge
  }

  const checkClientData = (raw, type) => {
    let data
    try {
      data = JSON.parse(raw.toString('utf8'))
    } catch {
      refuse('the browser data could not be read')
    }
    const issued = challenges.get(data?.challenge)
    challenges.delete(data?.challenge) // once only, whatever happens next
    if (!issued || issued.type !== type || issued.expires < now()) refuse('the challenge is unknown, used or too old: try again')
    if (data.type !== type) refuse(`wrong kind of answer: ${data.type}`)
    if (data.origin !== origin) refuse(`wrong address: ${data.origin}, expected ${origin}`)
    if (data.crossOrigin) refuse('the page was inside another site')
  }

  const checkAuthenticatorData = (data) => {
    if (data.length < 37) refuse('the authenticator data is too short')
    if (!data.subarray(0, 32).equals(sha256(rpId))) refuse('the passkey belongs to another site name')
    const flags = data[32]
    if (!(flags & FLAGS.present)) refuse('nobody confirmed it')
    if (!(flags & FLAGS.verified)) refuse('the device did not check fingerprint, face or PIN')
    return { syncable: Boolean(flags & FLAGS.syncable), synced: Boolean(flags & FLAGS.synced) }
  }

  return {
    createOptions: () => ({
      challenge: newChallenge('webauthn.create'),
      rp: { id: rpId, name: 'Rootbook passkey test' },
      user: { id: USER_ID, name: 'passkey-test', displayName: 'Rootbook passkey test (delete me)' },
      pubKeyCredParams: [{ type: 'public-key', alg: ES256 }, { type: 'public-key', alg: RS256 }],
      authenticatorSelection: { residentKey: 'required', requireResidentKey: true, userVerification: 'required' },
      attestation: 'none',
      timeout: 120000,
    }),

    signInOptions: () => ({
      challenge: newChallenge('webauthn.get'),
      rpId,
      userVerification: 'required',
      timeout: 120000,
    }),

    /** Stores the new passkey; throws PasskeyError with the reason when anything is off. */
    create({ id, clientData, authenticatorData, publicKey, alg } = {}) {
      checkClientData(bytes(clientData, 'browser data'), 'webauthn.create')
      const auth = bytes(authenticatorData, 'authenticator data')
      const flags = checkAuthenticatorData(auth)
      // Attested credential data: 16 bytes AAGUID, 2 bytes id length, then the id.
      const idBytes = bytes(id, 'passkey id')
      if (auth.length < 55 || !auth.subarray(55, 55 + auth.readUInt16BE(53)).equals(idBytes)) refuse('the passkey id does not match')
      if (alg !== ES256 && alg !== RS256) refuse(`unsupported key type: ${alg}`)
      let key
      try {
        key = createPublicKey({ key: bytes(publicKey, 'public key'), format: 'der', type: 'spki' })
      } catch {
        refuse('the public key could not be read')
      }
      if (key.asymmetricKeyType !== (alg === ES256 ? 'ec' : 'rsa')) refuse('the key is not of the type it claims')
      if (passkeys.size >= MAX_PASSKEYS) passkeys.delete(passkeys.keys().next().value)
      passkeys.set(id, { key, alg })
      return flags
    },

    /** Checks a sign-in; throws PasskeyError with the reason when anything is off. */
    signIn({ id, clientData, authenticatorData, signature } = {}) {
      const client = bytes(clientData, 'browser data')
      checkClientData(client, 'webauthn.get')
      const auth = bytes(authenticatorData, 'authenticator data')
      const flags = checkAuthenticatorData(auth)
      const passkey = passkeys.get(id)
      if (!passkey) refuse('this server does not know that passkey (it forgets them when it restarts): create one again')
      const signed = Buffer.concat([auth, sha256(client)])
      const key = passkey.alg === RS256 ? { key: passkey.key, padding: constants.RSA_PKCS1_PADDING } : passkey.key
      if (!verify('sha256', signed, key, bytes(signature, 'signature'))) refuse('the signature is wrong')
      return flags
    },
  }
}
