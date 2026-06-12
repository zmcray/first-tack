/// <reference types="vitest/config" />
import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

// https://vite.dev/config/
export default defineConfig({
  plugins: [react()],
  test: {
    // Curriculum tests brute-force sheet trim across a grid of 60s sails.
    testTimeout: 60_000,
  },
})
