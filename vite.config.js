import process from 'node:process'
import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

// Coverage instrumentation slows code down, so timing checks are skipped in a coverage run.
const coverageRun = process.argv.includes('--coverage')

// https://vite.dev/config/
export default defineConfig({
  plugins: [react()],
  preview: {
    headers: {
      'X-Content-Type-Options': 'nosniff',
      'X-Frame-Options': 'DENY',
      'Referrer-Policy': 'strict-origin-when-cross-origin',
      'Permissions-Policy': 'camera=(), microphone=(), geolocation=()'
    }
  },
  test: {
    include: ['src/**/*.test.{js,jsx}', 'spikes/**/*.test.js', 'deploy/**/*.test.js'],
    setupFiles: ['src/test/setup.js'],
    environment: 'node',
    env: { RB_COVERAGE: coverageRun ? '1' : '' },
    // Instrumented code is several times slower, so a coverage run gets more time per test.
    ...(coverageRun ? { testTimeout: 30000 } : {}),
    coverage: {
      provider: 'v8',
      reporter: ['text', 'html'],
      include: [
        'src/utils/**/*.js',
        'src/pages/ToolGuides.jsx',
        // Encryption, backup and export: what a regression would cost most.
        'src/vault/**/*.{js,jsx}',
        'src/backup/**/*.{js,jsx}',
        'src/export/**/*.{js,jsx}',
        'src/flows/**/*.js',
        'src/shell/LockDialog.jsx'
      ],
      exclude: ['**/*.test.{js,jsx}', 'src/vault/storeContract.js'],
      thresholds: {
        statements: 70,
        branches: 50,
        functions: 55,
        lines: 70,
        // Set a little under the coverage these had on 2026-12-20, so shrinking tests fail CI.
        // Re-measured 2026-12-22 under Vitest 5, whose v8 coverage counts statements and
        // branches more strictly; same tests, so only the lowered numbers changed.
        'src/vault/**': { statements: 95, branches: 86, functions: 92, lines: 95 },
        'src/backup/**': { statements: 87, branches: 85, functions: 85, lines: 90 },
        'src/import/**': { statements: 90, branches: 80, functions: 90, lines: 92 },
        'src/export/**': { statements: 96, branches: 80, functions: 98, lines: 98 },
        // Moved out of src/vault on 2026-12-24; limits set a little under their coverage that day.
        'src/flows/**': { statements: 98, branches: 82, functions: 98, lines: 98 },
        'src/shell/LockDialog.jsx': { statements: 88, branches: 76, functions: 92, lines: 93 },
      }
    }
  }
})
