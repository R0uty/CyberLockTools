// Vitest setup (vite.config.js `test.setupFiles`). Not part of the app build.
import { IDBKeyRange } from 'fake-indexeddb'
import { allowWeakIterationsForTests } from '../vault/lockCrypto.js'

// Locks in tests use 1,000 PBKDF2 iterations to stay fast; the app requires at least 100,000.
allowWeakIterationsForTests(true)

// Tests pass their own IDBFactory; browsers have key ranges as a global.
globalThis.IDBKeyRange ??= IDBKeyRange
