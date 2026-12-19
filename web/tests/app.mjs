// The built app for the page tests: Vite builds it once per test file into a scratch folder, served the way the
// screenshot server serves dist/ (scripts/shots.mjs: the fixture /api and cake's /static/ player files), and
// Playwright's Chromium opens it. The samples the pages show are read from src/data/fixtures/ for the expectations.
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs"
import os from "node:os"
import path from "node:path"
import { after, before, test } from "node:test"
import { fileURLToPath } from "node:url"
import { webkit } from "playwright-core"
import { build } from "vite"
import { launch, pickStyle, serve } from "../scripts/shots.mjs"

const web = path.join(path.dirname(fileURLToPath(import.meta.url)), "..")
const fixtures = path.join(web, "src", "data", "fixtures")

/** A sample answer from src/data/fixtures/ ("session", "session/2b9e-c4", "replay/7f3a-c1/0"). */
export const sample = (name) => JSON.parse(readFileSync(path.join(fixtures, `${name}.json`), "utf8"))

/** /api/overview's and /api/sessions' visit_upgrade after an upgrade from a version before 0.6.2: joining the tabs it
 *  recorded into sessions, or waiting to begin, for disk space for the backup it makes first or after that failed
 *  (before it begins, every tab is still to join). The samples answer null: every tab joined. */
export const VISIT_UPGRADE = {
  joining: { pending_tabs: 3480, total_tabs: 12000, waiting: null, needed_bytes: null },
  space: { pending_tabs: 12000, total_tabs: 12000, waiting: "space", needed_bytes: 1717986918 },
  backup: { pending_tabs: 12000, total_tabs: 12000, waiting: "backup", needed_bytes: null },
}

/** The sample detail of a session, wherever it lives. */
export function sessionSample(id) {
  const main = sample("session")
  return main.session.id === id ? main : sample(`session/${id}`)
}

export async function startApp() {
  const out = mkdtempSync(path.join(os.tmpdir(), "cake-web-test-"))
  await build({ root: web, configFile: path.join(web, "vite.config.ts"), logLevel: "silent", build: { outDir: out, emptyOutDir: true } })
  const server = await serve(out)
  // A browser that cannot start fails the tests with its error, once the server is closed and the build removed: a
  // server left listening keeps the test file's process alive, and node --test waits for it with no time limit.
  const browser = await launch().catch((error) => {
    server.close()
    rmSync(out, { recursive: true, force: true })
    throw error
  })
  const origin = `http://127.0.0.1:${server.address().port}`
  return {
    origin,
    browser,
    url: (route) => `${origin}/index.html${route}`,
    async close() {
      await browser.close()
      server.close()
      rmSync(out, { recursive: true, force: true })
    },
  }
}

/** A test file's app in Chromium, and in WebKit, the engine of Safari, where Playwright's is installed (npx
 *  playwright-core install webkit): gives what runs a test in each; WebKit's is skipped, saying why, where it isn't. */
export function inBrowsers() {
  const missing = !existsSync(webkit.executablePath()) && "needs Playwright's WebKit (npx playwright-core install webkit)"
  let app, safari
  before(async () => {
    app = await startApp()
    if (!missing) safari = await webkit.launch()
  })
  after(async () => { await safari?.close(); await app?.close() })
  return (name, run) => {
    test(`Chromium: ${name}`, () => run(app))
    test(`WebKit: ${name}`, { skip: missing }, () => run({ ...app, browser: safari }))
  }
}

/** How each agent avatar under `locator` is drawn: its body's outline (which blob) and its fill, as the browser paints
 *  them. */
export const avatarLooks = (locator) => locator.locator("svg.avatar").evaluateAll((avatars) => avatars.map((avatar) => {
  const body = avatar.querySelector('path[class^="f-avatar"]')
  return { d: body.getAttribute("d"), fill: getComputedStyle(body).fill }
}))

/** The grey Bot and Unknown use (--unsure), as the browser paints it. */
export const unsureGrey = (page) => page.evaluate(() => {
  const probe = document.createElement("span")
  probe.style.color = "var(--unsure)"
  document.body.append(probe)
  const grey = getComputedStyle(probe).color
  probe.remove()
  return grey
})

/** The widths the sessions' rows are checked at (px): small and large phones, a tablet held upright, desktops. */
export const TABLET = 768, ROW_WIDTHS = [320, 360, 390, 430, TABLET, 1024, 1280]

/** What is out of place in a page's session rows: a tag, words or a timeline past the row's edges or over another part
 *  of it, or a tag that cuts its own words off. Empty when every row is right. */
export const outOfPlace = (page) => page.locator('a[href*="#/sessions/"]').evaluateAll((rows) => rows.flatMap((row) => {
  const name = (el) => el.textContent.replace(/\s+/g, " ").trim() || "the timeline"
  const edge = row.getBoundingClientRect(), wrong = []
  const words = [...row.querySelectorAll("span, b")].filter((el) => !el.closest('[data-slot="badge"], svg') && [...el.childNodes].some((node) => node.nodeType === Node.TEXT_NODE && node.textContent.trim()))
  const parts = [...row.querySelectorAll('[data-slot="badge"], [data-mini-timeline]'), ...words]
    .map((el) => ({ el, box: el.getBoundingClientRect() })).filter(({ box }) => box.width > 0)
  for (const [i, { el, box }] of parts.entries()) {
    const past = Math.round(Math.max(box.right - edge.right, edge.left - box.left))
    if (past > 0) wrong.push(`${name(el)}: ${past}px past its row`)
    if (el.dataset.slot === "badge" && (el.scrollWidth > el.clientWidth + 1 || el.scrollHeight > el.clientHeight + 1)) wrong.push(`${name(el)}: cut off`)
    for (const other of parts.slice(i + 1)) {
      const wide = Math.min(box.right, other.box.right) - Math.max(box.left, other.box.left), high = Math.min(box.bottom, other.box.bottom) - Math.max(box.top, other.box.top)
      if (wide > 1 && high > 1 && !el.contains(other.el) && !other.el.contains(el)) wrong.push(`${name(el)} over ${name(other.el)}`)
    }
  }
  return wrong
}))

/** The agents' tags of a page's session rows whose words take more than one line. */
export const wrapped = (page) => page.locator('a[href*="#/sessions/"] [data-slot="badge"][data-variant="tag"]').evaluateAll((tags) => tags
  .filter((tag) => tag.getBoundingClientRect().height > parseFloat(getComputedStyle(tag).minHeight) + 1).map((tag) => tag.textContent.replace(/\s+/g, " ").trim()))

/** Once a scroll has landed: the browser tells the page about a scroll on the next frame, and a tooltip open by then
 *  closes on it (Radix closes tooltips on scroll), so a test focuses a trigger only after this. */
export const scrolled = (page) => page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))))

/** A fresh tab at `width` (light, still: reduced motion), with every request it makes noted; in `style` when given, as
 *  the Style menu leaves it, else in the default a browser that picked nothing shows. */
export async function openTab(app, { width = 1280, style } = {}) {
  const context = await app.browser.newContext({ viewport: { width, height: 900 }, colorScheme: "light", reducedMotion: "reduce" })
  if (style) await pickStyle(context, style)
  const page = await context.newPage()
  // CAKE_CPU_THROTTLE=<rate>: the page runs on a CPU that many times slower (Chrome's CPU throttling), as on a busy
  // machine, where frames come far apart: the replay tests' clocks hold at 12 (player.mjs frameClock)
  const rate = Number(process.env.CAKE_CPU_THROTTLE || 1)
  if (rate > 1) await (await context.newCDPSession(page)).send("Emulation.setCPUThrottlingRate", { rate })
  const requests = []
  page.on("request", (request) => requests.push(request.url()))
  return { page, requests, close: () => context.close() }
}
