import { expect } from 'vitest'

// Coverage instrumentation slows code several times over, so speed limits are checked only in
// plain runs (`npm test`, which CI also runs). `RB_COVERAGE` is set by vite.config.js.
export const checksSpeed = !globalThis.process?.env?.RB_COVERAGE

/** Fails when `ms` is not under `limit`, except in a coverage run. */
export function expectFast(ms, limit) {
  if (checksSpeed) expect(ms).toBeLessThan(limit)
}
