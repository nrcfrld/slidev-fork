import type { Browser } from 'playwright-chromium'
import fs from 'node:fs/promises'
import { resolve as resolveModule } from 'mlly'
import { dirname } from 'pathe'

export const COVERS_CACHE_DIR = '.slidev/covers'

const VIEWPORT = { width: 1280, height: 720 }

/**
 * Headless browsers refuse Slidev's screen wake lock, which logs an error on every
 * page. Automated pages don't need it, so hide it.
 */
export function hideWakeLock() {
  delete (Navigator.prototype as any).wakeLock
}

async function importPlaywright(root: string): Promise<typeof import('playwright-chromium')> {
  try {
    return await import(await resolveModule('playwright-chromium', { url: root }))
  }
  catch {}
  try {
    return await import('playwright-chromium')
  }
  catch {
    throw new Error('playwright-chromium is not installed')
  }
}

/**
 * Takes deck covers: a screenshot of the first slide. Shares one browser
 * across covers, launched on the first one.
 */
export function createCoverCapturer(root: string) {
  let browser: Promise<Browser> | undefined

  async function capture(deckUrl: string, dest: string, options: { timeout?: number, dark?: boolean } = {}) {
    browser ??= importPlaywright(root).then(({ chromium }) => chromium.launch())
    const page = await (await browser).newPage({ viewport: VIEWPORT })
    try {
      await page.addInitScript(hideWakeLock)
      await page.emulateMedia({
        colorScheme: options.dark ? 'dark' : 'light',
      })
      await page.goto(deckUrl, { waitUntil: 'networkidle', timeout: options.timeout ?? 30000 })
      const slide = page.locator('#slide-content')
      await page.locator('#slide-content .slidev-page-1 .slidev-layout').first().waitFor({ timeout: options.timeout ?? 30000 })
      await page.evaluate(() => document.fonts.ready)
      // Let enter animations of the first slide settle
      await page.waitForTimeout(500)
      await fs.mkdir(dirname(dest), { recursive: true })
      await slide.screenshot({ path: dest })
    }
    finally {
      await page.close()
    }
  }

  async function close() {
    const current = browser
    browser = undefined
    await (await current?.catch(() => undefined))?.close()
  }

  return { capture, close }
}

/**
 * Whether a cover is missing or older than the deck's entry file
 */
export async function isCoverStale(cover: string, entry: string) {
  const [coverStat, entryStat] = await Promise.all([
    fs.stat(cover).catch(() => undefined),
    fs.stat(entry),
  ])
  return !coverStat || coverStat.mtimeMs < entryStat.mtimeMs
}
