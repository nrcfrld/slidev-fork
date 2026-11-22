/* eslint-disable no-console -- terminal output of a CLI command */
import type { BuildArgs } from '@slidev/types'
import type { ResolvedWorkspace, WorkspaceDeck } from '.'
import { spawn } from 'node:child_process'
import fs from 'node:fs/promises'
import http from 'node:http'
import os from 'node:os'
import process from 'node:process'
import { fileURLToPath } from 'node:url'
import { bold, cyan, dim, green, red, yellow } from 'ansis'
import connect from 'connect'
import { getPort } from 'get-port-please'
import { dirname, join, relative, resolve } from 'pathe'
import sirv from 'sirv'
import { COVERS_CACHE_DIR, createCoverCapturer } from './covers'
import { escapeHtml, renderWorkspacePage } from './page'

export interface WorkspaceBuildArgs extends Omit<BuildArgs, 'entry'> {
  'covers': boolean
  'theme'?: string
  'router-mode'?: 'hash' | 'history' | 'memory'
  'concurrency'?: number
}

/**
 * Options of `slidev build` passed on to each deck's build
 */
const PASSED_OPTIONS = [
  'theme',
  'download',
  'without-notes',
  'router-mode',
  'inspect',
  'dark',
  'timeout',
  'wait',
  'wait-until',
  'with-clicks',
  'executable-path',
  'scale',
] as const

export async function buildWorkspace(workspace: ResolvedWorkspace, args: WorkspaceBuildArgs) {
  const base = args.base || '/'
  if (!base.startsWith('/') || !base.endsWith('/'))
    throw new Error('Base URL must start and end with a slash "/"')

  const out = resolve(workspace.root, args.out || 'dist')
  const coversOut = join(out, 'covers')
  const coversCache = join(workspace.root, COVERS_CACHE_DIR)
  await fs.mkdir(coversOut, { recursive: true })
  await fs.mkdir(coversCache, { recursive: true })

  const concurrency = Math.max(1, args.concurrency ?? Math.min(4, Math.floor(os.availableParallelism() / 2)))
  const start = Date.now()
  console.log(`\n${dim('  Building')} ${workspace.decks.length} ${dim(`decks, ${concurrency} at a time`)}`)

  // One server for the whole site, to capture covers as decks finish
  const app = connect()
  const server = http.createServer(app)
  const port = await getPort({
    port: 12446,
    random: false,
    portRange: [12446, 12600],
  })
  await new Promise<void>(r => server.listen(port, 'localhost', r))
  const capturer = createCoverCapturer(workspace.root)
  let captureCovers = args.covers
  const covers = new Set<string>()
  const coverTasks: Promise<void>[] = []

  async function captureCover(deck: WorkspaceDeck, deckBase: string) {
    const cover = join(coversOut, `${deck.name}.png`)
    try {
      await capturer.capture(`http://localhost:${port}${deckBase}`, cover, { timeout: args.timeout, dark: args.dark })
      // Cached so the dev grid can show it too
      await fs.copyFile(cover, join(coversCache, `${deck.name}.png`))
      covers.add(deck.name)
    }
    catch (error) {
      const message = (error as Error)?.message || String(error)
      // Without a browser every capture fails the same way
      if (message.includes('playwright-chromium')) {
        if (captureCovers)
          console.warn(yellow('  Install playwright-chromium to get cover screenshots, or pass --covers=false.'))
        captureCovers = false
      }
      else {
        console.warn(yellow(`  Could not capture a cover for "${deck.name}", using a title card instead. ${message.split('\n')[0]}`))
      }
    }
  }

  const built: WorkspaceDeck[] = []
  const queue = [...workspace.decks]
  async function worker() {
    for (let deck = queue.shift(); deck; deck = queue.shift()) {
      const deckBase = `${base}${deck.name}/`
      const outDir = join(out, deck.name)
      const deckStart = Date.now()
      await fs.rm(outDir, { recursive: true, force: true })
      const result = await buildDeck(deck, deckBase, outDir, args)
      if (!result.ok) {
        console.error(red(`  ✗ ${deck.name} could not be built:`))
        console.error(dim(result.output.trim().split('\n').slice(-20).map(l => `    ${l}`).join('\n')))
        process.exitCode = 1
        continue
      }
      built.push(deck)
      console.log(`${green('  ✓')} ${bold(deck.name)} ${dim(`${((Date.now() - deckStart) / 1000).toFixed(1)}s →`)} ${cyan(relative(workspace.root, outDir))}`)
      app.use(deckBase, sirv(outDir, { etag: true, single: true, dev: true }))
      if (captureCovers)
        coverTasks.push(captureCover(deck, deckBase))
    }
  }

  try {
    await Promise.all(Array.from({ length: concurrency }, worker))
    await Promise.all(coverTasks)
  }
  finally {
    await capturer.close()
    server.close()
  }

  // Keep the workspace order, whatever order the builds finished in
  const decks = workspace.decks.filter(deck => built.includes(deck))
  await fs.writeFile(join(out, 'index.html'), renderWorkspacePage({
    workspace: { ...workspace, decks },
    mode: 'build',
    coverUrl: deck => covers.has(deck.name)
      ? `covers/${deck.name}.png`
      : undefined,
    deckUrl: deck => `${deck.name}/`,
  }), 'utf-8')
  // Single page app fallback for each deck: Netlify reads _redirects, GitHub Pages serves 404.html
  await fs.writeFile(
    join(out, '_redirects'),
    `${decks.map(deck => `${base}${deck.name}/*    ${base}${deck.name}/index.html   200`).join('\n')}\n`,
    'utf-8',
  )
  await fs.writeFile(join(out, '404.html'), renderNotFoundPage(base, decks.map(d => d.name), workspace.title), 'utf-8')

  console.log(`\n${green('  ✓')} Built ${decks.length} of ${workspace.decks.length} decks in ${((Date.now() - start) / 1000).toFixed(1)}s into ${cyan(relative(process.cwd(), out) || '.')}\n`)
  return { out, built: decks }
}

function buildDeck(deck: WorkspaceDeck, deckBase: string, outDir: string, args: WorkspaceBuildArgs) {
  const cliBin = fileURLToPath(new URL('../bin/slidev.mjs', import.meta.url))
  const passed = PASSED_OPTIONS.flatMap((name) => {
    const value = args[name]
    if (value == null || value === false)
      return []
    return value === true
      ? [`--${name}`]
      : [
          `--${name}`,
          String(value),
        ]
  })
  return new Promise<{ ok: boolean, output: string }>((resolvePromise) => {
    const child = spawn(
      process.execPath,
      [
        cliBin,
        'build',
        deck.entry,
        '--base',
        deckBase,
        '--out',
        outDir,
        ...passed,
      ],
      {
        cwd: dirname(deck.entry),
        stdio: ['ignore', 'pipe', 'pipe'],
      },
    )
    let output = ''
    const collect = (chunk: string) => output = (output + chunk).slice(-20000)
    child.stdout.setEncoding('utf8').on('data', collect)
    child.stderr.setEncoding('utf8').on('data', collect)
    child.on('error', error => resolvePromise({
      ok: false,
      output: String(error),
    }))
    child.on('close', code => resolvePromise({ ok: code === 0, output }))
  })
}

/**
 * GitHub Pages serves this for paths without a file, such as a link to slide 3
 * of a deck. It loads that deck's page in place, keeping the URL, so the deck
 * opens on the right slide.
 */
export function renderNotFoundPage(base: string, decks: string[], title: string) {
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escapeHtml(title)}</title>
<script>
(() => {
  const base = ${JSON.stringify(base)}
  const decks = ${JSON.stringify(decks).replace(/</g, '\\u003C')}
  const path = location.pathname
  const deck = decks.find(name => path === base + name || path.startsWith(base + name + '/'))
  if (!deck) return
  // Hide the message while the deck loads
  document.documentElement.style.visibility = 'hidden'
  fetch(base + deck + '/index.html')
    .then(res => res.ok ? res.text() : Promise.reject(new Error(res.statusText)))
    .then((html) => {
      document.open()
      document.write(html)
      document.close()
    })
    .catch(() => document.documentElement.style.visibility = '')
})()
</script>
<style>
body { margin: 0; min-height: 100vh; display: grid; place-content: center; font: 16px/1.5 system-ui, sans-serif; background: #1d1521; color: #f3ebe1; }
a { color: #f2b356; }
</style>
</head>
<body>
<p>This page doesn't exist. <a href="${escapeHtml(base)}">See all decks</a></p>
</body>
</html>
`
}
