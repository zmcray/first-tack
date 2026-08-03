#!/usr/bin/env node
// @ts-check
/**
 * Deterministic visual-capture driver.
 *
 * Renders named camera presets (src/render/capture.ts) from the running app to
 * PNGs so the look of the sim can be reviewed, diffed and iterated on like any
 * other artefact. This is the feedback loop for render work: unit tests can
 * prove the wave field is continuous, but only a picture can show the ocean
 * reads as water.
 *
 *   npm run shot                      # every preset -> shots/<preset>.png
 *   npm run shot -- --preset hero     # one preset
 *   npm run shot -- --out shots/after # write into a named directory
 *   npm run shot -- --width 1600 --height 900
 *
 * Boots its own vite dev server on a free port unless --url is given, so
 * parallel captures never fight over 5173.
 */
import { chromium } from 'playwright'
import { spawn } from 'node:child_process'
import { mkdir, writeFile, rm } from 'node:fs/promises'
import { createServer } from 'node:net'
import path from 'node:path'
import process from 'node:process'

const REPO_ROOT = path.resolve(import.meta.dirname, '..')

const parseArgs = (argv) => {
  const args = { out: 'shots', width: 1600, height: 900, presets: null, url: null, timeoutMs: 180_000, headed: true }
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]
    const next = () => argv[++i]
    if (a === '--preset') args.presets = (args.presets ?? []).concat(next().split(','))
    else if (a === '--out') args.out = next()
    else if (a === '--url') args.url = next()
    else if (a === '--width') args.width = Number(next())
    else if (a === '--height') args.height = Number(next())
    else if (a === '--timeout') args.timeoutMs = Number(next()) * 1000
    else if (a === '--swiftshader') args.headed = false
    else if (a === '--help' || a === '-h') {
      console.log('usage: npm run shot -- [--preset id[,id]] [--out dir] [--url http://…] [--width n] [--height n]')
      process.exit(0)
    } else throw new Error(`unknown flag: ${a}`)
  }
  return args
}

/** Ask the OS for an unused port so concurrent shot runs never collide. */
const freePort = () =>
  new Promise((resolve, reject) => {
    const srv = createServer()
    srv.on('error', reject)
    srv.listen(0, '127.0.0.1', () => {
      const { port } = srv.address()
      srv.close(() => resolve(port))
    })
  })

/** Start `vite` and resolve once it prints a URL we can hit. */
const startDevServer = async (port) => {
  const child = spawn('npx', ['vite', '--port', String(port), '--strictPort', '--host', '127.0.0.1'], {
    cwd: REPO_ROOT,
    stdio: ['ignore', 'pipe', 'pipe'],
    env: { ...process.env, FORCE_COLOR: '0' },
  })
  const url = `http://127.0.0.1:${port}/`
  let log = ''
  child.stdout.on('data', (d) => { log += d.toString() })
  child.stderr.on('data', (d) => { log += d.toString() })

  const deadline = Date.now() + 60_000
  // Poll rather than scrape stdout: vite's banner format is not a contract.
  for (;;) {
    if (child.exitCode !== null) throw new Error(`vite exited (${child.exitCode}):\n${log}`)
    try {
      const res = await fetch(url, { signal: AbortSignal.timeout(2000) })
      if (res.ok) break
    } catch { /* not up yet */ }
    if (Date.now() > deadline) throw new Error(`vite did not come up on ${url}:\n${log}`)
    await new Promise((r) => setTimeout(r, 250))
  }
  return { url, stop: () => { child.kill('SIGTERM') } }
}

const main = async () => {
  const args = parseArgs(process.argv.slice(2))
  const outDir = path.resolve(REPO_ROOT, args.out)
  await rm(outDir, { recursive: true, force: true })
  await mkdir(outDir, { recursive: true })

  let server = null
  let url = args.url
  if (!url) {
    server = await startDevServer(await freePort())
    url = server.url
  }

  // Headed by default, because the capture has to be TRUTHFUL before it is
  // convenient. The headless shell can only reach GL through SwiftShader, and
  // SwiftShader silently fails this scene's PBR path: every MeshStandardMaterial
  // comes back pure black while the water and sky (custom shaders) render fine.
  // A reviewer looking at that sheet would "fix" a lighting bug that does not
  // exist. A headed Chromium gets the real GPU through ANGLE/Metal, so what is
  // captured is what a player sees. --swiftshader opts back into the fast,
  // headless, untruthful path for CI smoke checks only.
  const browser = await chromium.launch({
    headless: !args.headed,
    args: args.headed
      ? ['--ignore-gpu-blocklist', '--enable-gpu-rasterization', '--disable-lcd-text']
      : ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'],
  })

  const results = []
  try {
    const page = await browser.newPage({
      viewport: { width: args.width, height: args.height },
      deviceScaleFactor: 1,
    })
    const consoleErrors = []
    page.on('console', (m) => { if (m.type() === 'error') consoleErrors.push(m.text()) })
    page.on('pageerror', (e) => consoleErrors.push(String(e)))

    await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 60_000 })
    await page.waitForFunction(() => Boolean(window.__ftCapture), null, { timeout: args.timeoutMs })

    const presetIds =
      args.presets ?? (await page.evaluate(() => window.__ftCapture.presets.map((p) => p.id)))
    const intents = await page.evaluate(() =>
      Object.fromEntries(window.__ftCapture.presets.map((p) => [p.id, p.intent])),
    )

    // One paused world for the whole run: presets share the stepping budget, so
    // shooting the 20 s preset after the 14 s one only costs the 6 s difference.
    await page.evaluate(() => window.__ftCapture.pause())

    let simulated = 0
    for (const id of presetIds) {
      const t0 = Date.now()
      // Render AND read back inside one page task. A WebGL drawing buffer is
      // cleared once the browser composites it, so a screenshot taken in a
      // later round-trip races the compositor and comes back blank; grabbing
      // the pixels in the same task as the draw call sidesteps that entirely
      // (and avoids Playwright's element-stability wait, which a
      // continuously-redrawing canvas never satisfies).
      const { dataUrl, spent } = await page.evaluate(
        ([presetId, already]) => {
          const p = window.__ftCapture.presets.find((x) => x.id === presetId)
          if (!p) throw new Error(`unknown preset ${presetId}`)
          // Wind forward only the delta since the last preset — the world is
          // shared and already sitting at `already` seconds.
          const delta = Math.max(0, p.seconds - already)
          window.__ftCapture.shoot(presetId, { seconds: delta })
          const canvas = document.querySelector('canvas')
          if (!canvas) throw new Error('no canvas in document')
          return { dataUrl: canvas.toDataURL('image/png'), spent: already + delta }
        },
        [id, simulated],
      )
      simulated = spent
      const file = path.join(outDir, `${id}.png`)
      await writeFile(file, Buffer.from(dataUrl.split(',')[1], 'base64'))
      results.push({ id, file: path.relative(REPO_ROOT, file), intent: intents[id], ms: Date.now() - t0 })
      console.log(`  ✓ ${id.padEnd(14)} ${path.relative(REPO_ROOT, file)}  (${Date.now() - t0} ms)`)
    }

    await writeFile(
      path.join(outDir, 'manifest.json'),
      JSON.stringify({ url, width: args.width, height: args.height, consoleErrors, shots: results }, null, 2),
    )
    if (consoleErrors.length) {
      console.error(`\n⚠ ${consoleErrors.length} console error(s):`)
      for (const e of consoleErrors.slice(0, 10)) console.error(`   ${e}`)
    }
  } finally {
    await browser.close()
    server?.stop()
  }
  console.log(`\n${results.length} shot(s) → ${path.relative(REPO_ROOT, outDir)}/`)
}

main().catch((e) => {
  console.error(e)
  process.exit(1)
})
