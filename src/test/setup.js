// Vitest setup (vite.config.js `test.setupFiles`). Not part of the app build.
import { allowWeakIterationsForTests } from '../vault/lockCrypto.js'

// Locks in tests use 1,000 PBKDF2 iterations to stay fast; the app requires at least 100,000.
allowWeakIterationsForTests(true)
