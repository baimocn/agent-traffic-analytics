// How the built index.html asks for its files (vite.config.ts itsFiles), so that none of them leaves the page blank for
// good: a script tag for each script that main imports and no modulepreload link, which Safari's engine keeps for the
// page's next load although it failed (WebKit bug 270357); and the stylesheet after the page's content, as a browser
// paints nothing before one of <head> is in. A build that finds nothing to write so fails. Then in Chromium, and in
// WebKit where it is installed: the page is drawn once its stylesheet is in force, however late that is, and without it
// when it can't be had (src/lib/stylesheet.ts); and after its files failed, one reload opens it.
// What the page says while they don't come: not-drawn.test.mjs; in every browser: tests/browser/dashboard_matrix.py.
// Usage: node --test tests/
import assert from "node:assert/strict"
import path from "node:path"
import { test } from "node:test"
import { fileURLToPath } from "node:url"
import { build } from "vite"
import { inBrowsers, openTab } from "./app.mjs"
import { SHOWN, heading, until } from "./silent-server.mjs"

const web = path.join(path.dirname(fileURLToPath(import.meta.url)), "..")
const PLACE = "<!-- the stylesheet -->" // in index.html
const STYLES = "**/assets/*.css", FILES = "**/assets/*"
const opened = heading("Connect your website")

/** The files a build writes; more: what differs from vite.config.ts. */
const built = async (more = {}) => [await build({ root: web, configFile: path.join(web, "vite.config.ts"), logLevel: "silent", ...more, build: { write: false, ...more.build } })].flat().flatMap((one) => one.output)

test("the built index.html asks for every script that main imports by a tag, and for its stylesheet after its words", async () => {
  const files = await built(), page = files.find((file) => file.fileName === "index.html").source
  const needed = new Set([files.find((file) => file.type === "chunk" && file.isEntry).fileName])
  for (const name of needed) for (const imported of files.find((file) => file.fileName === name).imports) needed.add(imported)
  const tags = [...page.matchAll(/<script type="module" crossorigin src="\.\/([^"]+)"><\/script>/g)].map((tag) => tag[1])
  assert.ok(needed.size > 1)
  assert.deepEqual(tags.sort(), [...needed].sort())
  assert.equal(page.split("<script").length - 1, tags.length)
  assert.doesNotMatch(page, /modulepreload/)
  assert.match(page, /<\/head>[^]*id="not-drawn"[^]*<link rel="stylesheet"[^]*<link rel="preload" as="font"/)
  assert.equal(page.split("stylesheet").length - 1, 1)
})

// The scripts that 0.6.7's index.html asked for by modulepreload. Where they failed once, as while AgentCake restarts for
// an upgrade, Safari takes that failure for the same address on this page's load too.
const PRELOADED_BEFORE = ["rolldown-runtime-XKyaHtl9.js", "react-PLEEyYEM.js", "charts-CftFPgKy.js", "ui-BNySFMx6.js"]
test("no script is at an address that 0.6.7's page asked for by modulepreload", async () => {
  const names = (await built()).map((file) => path.basename(file.fileName))
  assert.deepEqual(names.filter((name) => PRELOADED_BEFORE.includes(name)), [])
})

for (const [what, without] of Object.entries({
  "place for its stylesheet": { plugins: [{ name: "no-place", transformIndexHtml: { order: "pre", handler: (html) => html.replace(PLACE, "") } }] },
  "script that main imports": { build: { rolldownOptions: { output: { codeSplitting: false } } } },
})) {
  test(`a build whose index.html has no ${what} fails`, () => assert.rejects(built(without), /index\.html needs/))
}

const inEachBrowser = inBrowsers()

/** The page in a tab of its own, with what answers its stylesheet, and the font it is drawn in first. */
async function openWith(on, answer) {
  const tab = await openTab(on), { page } = tab
  await page.route(STYLES, answer)
  await page.addInitScript(() => new MutationObserver((_, me) => {
    if (!document.getElementById("root")?.childElementCount) return
    me.disconnect()
    window.firstFont = getComputedStyle(document.body).fontFamily
  }).observe(document, { childList: true, subtree: true }))
  await page.goto(on.url("#/"), { waitUntil: "commit" })
  return tab
}
const firstFont = (page) => page.evaluate(() => window.firstFont)
/** The scripts and the stylesheet the page asks for, once it has them all: the stylesheet's link comes after the scripts'
 *  tags. (Its DOMContentLoaded may wait for the stylesheet.) */
async function itsFiles(page) {
  await page.locator('link[rel="stylesheet"]').waitFor({ ...SHOWN, state: "attached" })
  return page.locator('script[src], link[rel="stylesheet"]').evaluateAll((els) => els.map((el) => el.src || el.href))
}

inEachBrowser("a page whose stylesheet comes late is drawn once it is in force, not before", async (on) => {
  let come
  const comes = new Promise((done) => { come = done }), tab = await openWith(on, async (route) => { await comes; await route.continue() }), { page } = tab
  try {
    const scripts = (await itsFiles(page)).filter((url) => url.endsWith(".js"))
    assert.ok(scripts.length > 1)
    await page.waitForFunction((all) => all.every((url) => performance.getEntriesByName(url)[0]?.responseEnd), scripts, SHOWN)
    await page.waitForTimeout(500) // a script that doesn't wait for it draws the page within this
    assert.equal(await firstFont(page), undefined)
    come()
    await opened(page).waitFor(SHOWN)
    assert.match(await firstFont(page), /AgentCake/)
    assert.equal(await page.locator('link[rel="stylesheet"]').count(), 1)
  } finally { await tab.close() }
})

inEachBrowser("a page whose stylesheet fails is drawn without it", async (on) => {
  const tab = await openWith(on, (route) => route.fulfill({ status: 502, body: "" })), { page } = tab
  try {
    await opened(page).waitFor(SHOWN)
    assert.doesNotMatch(await firstFont(page), /AgentCake/)
  } finally { await tab.close() }
})

inEachBrowser("a page whose files failed opens once it is loaded again, with its stylesheet", async (on) => {
  const tab = await openTab(on), { page } = tab
  try {
    const failed = new Set(), fails = (route) => route.fulfill({ status: 502, body: "" }).then(() => failed.add(route.request().url()))
    await page.route(FILES, fails)
    await page.goto(on.url("#/"), { waitUntil: "commit" })
    const files = await itsFiles(page)
    await until(page, () => files.every((url) => failed.has(url)), "its scripts and its stylesheet fail")
    await page.unroute(FILES, fails)
    await page.reload({ waitUntil: "commit" })
    await opened(page).waitFor(SHOWN)
    assert.match(await page.evaluate(() => getComputedStyle(document.body).fontFamily), /AgentCake/)
  } finally { await tab.close() }
})
