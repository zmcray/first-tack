#!/usr/bin/env node
// @ts-check
/**
 * One-off geometry probe.
 *
 * Answers "where actually is the boat relative to the water" with numbers
 * instead of by squinting at a render. Walks the live scene graph, reports the
 * world-space Y of the things that decide whether the boat looks afloat (deck
 * edge, cockpit sole, coaming top) against the sea height sampled at the same
 * world column, and dumps the rig's pose.
 *
 *   node scripts/diag.mjs
 */
import { chromium } from 'playwright'
import { spawn } from 'node:child_process'
import { createServer } from 'node:net'
import path from 'node:path'
import process from 'node:process'

const REPO_ROOT = path.resolve(import.meta.dirname, '..')

const freePort = () =>
  new Promise((resolve, reject) => {
    const srv = createServer()
    srv.on('error', reject)
    srv.listen(0, '127.0.0.1', () => {
      const { port } = srv.address()
      srv.close(() => resolve(port))
    })
  })

const startDevServer = async (port) => {
  const child = spawn('npx', ['vite', '--port', String(port), '--strictPort', '--host', '127.0.0.1'], {
    cwd: REPO_ROOT,
    stdio: ['ignore', 'pipe', 'pipe'],
    env: { ...process.env, FORCE_COLOR: '0' },
  })
  const url = `http://127.0.0.1:${port}/`
  const deadline = Date.now() + 60_000
  for (;;) {
    if (child.exitCode !== null) throw new Error(`vite exited ${child.exitCode}`)
    try {
      const res = await fetch(url, { signal: AbortSignal.timeout(2000) })
      if (res.ok) break
    } catch { /* not up */ }
    if (Date.now() > deadline) throw new Error('vite did not come up')
    await new Promise((r) => setTimeout(r, 250))
  }
  return { url, stop: () => child.kill('SIGTERM') }
}

const main = async () => {
  const server = await startDevServer(await freePort())
  const browser = await chromium.launch({ headless: false, args: ['--ignore-gpu-blocklist'] })
  try {
    const page = await browser.newPage({ viewport: { width: 900, height: 600 } })
    await page.goto(server.url, { waitUntil: 'domcontentloaded', timeout: 60_000 })
    await page.waitForFunction(() => Boolean(window.__ftCapture), null, { timeout: 120_000 })
    await page.evaluate(() => window.__ftCapture.pause())
    await page.evaluate(() => window.__ftCapture.shoot('hero'))

    const report = await page.evaluate(() => {
      const h = window.__ftDiag
      if (!h) return { error: 'no __ftDiag; add the dev hook in simSurface' }
      return h()
    })
    console.log(JSON.stringify(report, null, 2))
  } finally {
    await browser.close()
    server.stop()
  }
}

main().catch((e) => { console.error(e); process.exit(1) })
