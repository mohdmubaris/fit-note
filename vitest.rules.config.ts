import { defineConfig } from 'vitest/config'

// Firestore security-rule tests. They need the Firestore emulator (Java 11+), so they are kept out
// of the normal `npm test` and run with `npm run test:rules` (see docs/FIREBASE-SETUP.md).
export default defineConfig({
  test: { include: ['tests-rules/**/*.test.ts'], environment: 'node', testTimeout: 30_000, hookTimeout: 30_000, fileParallelism: false },
})
