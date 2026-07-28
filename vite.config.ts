/// <reference types="vitest/config" />
import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

// https://vite.dev/config/
export default defineConfig({
  plugins: [react()],
  build: {
    rollupOptions: {
      output: {
        // Split the big stable libraries (three, react) into a long-cacheable
        // vendor chunk so the app entry stays small and the 500 kB chunk
        // warning only fires if OUR code bloats.
        manualChunks(id) {
          if (id.includes('node_modules/three/')) return 'three'
          if (id.includes('node_modules/react') || id.includes('node_modules/scheduler')) return 'react'
        },
      },
    },
  },
  test: {
    // Curriculum tests brute-force sheet trim across a grid of 60s sails.
    testTimeout: 60_000,
    exclude: [
      '**/node_modules/**',
      '**/dist/**',
      // Agent worktrees live UNDER the repo root, so each one is a second full
      // copy of the source tree. Without this, `vitest run` collects every
      // worktree's suite as well as our own and the reported test count is a
      // multiple of the real one — which silently destroys the "is the suite
      // still green, and did the count move the way I expected" signal.
      '**/.claude/worktrees/**',
    ],
  },
})
