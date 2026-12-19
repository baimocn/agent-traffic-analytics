// A server that takes a request and doesn't answer it, for the tests of what the pages do then (DESIGN.md §6.3:
// slow.test.mjs, slow-changes.test.mjs, slow-replay.test.mjs): the page's own clock is moved past the limits
// (src/lib/slow.ts), so no test waits for them.
import assert from "node:assert/strict"
import { LOST_MS } from "../src/lib/slow.ts"
import { WORDS } from "../src/lib/words.ts"
import { openTab } from "./app.mjs"

export const WAIT_MS = 15000
export const SHOWN = { timeout: WAIT_MS }
export const GONE = { state: "detached", timeout: WAIT_MS }
export const NOW = new Date("2026-12-01T12:00:00Z")
export const SAYS = WORDS.slow

export const heading = (name, level) => (page) => page.getByRole("heading", { name, level }).first()
export const text = (said) => (page) => page.getByText(said, { exact: true }).first()
export const css = (selector) => (page) => page.locator(selector)
export const button = (page, name) => page.getByRole("button", { name, exact: true })

/** Once `is()` holds: what a page sends, or gives up, reaches the test a moment later. */
export async function until(page, is, what, ms = WAIT_MS) {
  for (const end = Date.now() + ms; !is();) {
    assert.ok(Date.now() < end, what)
    await page.waitForTimeout(20)
  }
}

/** Once the page has drawn what the last answer, or a limit that passed, made of it. */
export const drawn = (page) => page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))))

/** Whether a reader sees it without scrolling: inside the window, with nothing over it. */
export const inView = (locator) => locator.evaluate((el) => {
  const { left, right, top, bottom } = el.getBoundingClientRect()
  return top >= 0 && bottom <= window.innerHeight && el.contains(document.elementFromPoint((left + right) / 2, (top + bottom) / 2))
})

/** A tab with the page's own clock; `answers`: { glob: json } in place of the samples'. */
export async function open(app, { answers = {}, width } = {}) {
  const tab = await openTab(app, { width })
  await tab.page.clock.install({ time: NOW })
  for (const [glob, json] of Object.entries(answers)) await tab.page.route(glob, (route) => route.fulfill({ json }))
  return tab
}

/** What the server does with the page's requests to `glob` by `method`, answering `answer` in place of the sample (also
 *  from now on: says()). Once it holds(), it takes them and doesn't answer; it recovers() for new ones, and answers()
 *  those it took too. sent: the addresses asked for, all of them; taken: the requests it held; cancelled: those of them
 *  that the page gave up. */
export async function silentServer(page, glob, { method = "GET", answer } = {}) {
  const sent = [], taken = [], cancelled = []
  let silent = false
  const reply = (route) => (answer ? route.fulfill(answer) : route.fallback())
  await page.route(glob, (route) => {
    if (route.request().method() !== method) return route.fallback()
    sent.push(route.request().url())
    if (!silent) return reply(route)
    taken.push(route)
  })
  page.on("requestfailed", (request) => { if (taken.some((route) => route.request() === request)) cancelled.push(request) })
  const recovers = () => { silent = false }
  return {
    sent, taken, cancelled, reply, recovers, holds: () => { silent = true }, says: (now) => { answer = now },
    answers: () => { recovers(); return Promise.all(taken.map(reply)) },
    /** How often the page has asked again, since the server recovered, for what that took (what it took: taken). */
    repeats: () => sent.filter((url) => taken.some((route) => route.request().url() === url)).length - taken.length,
  }
}

/** Once a page has all it loads (a session's replay too, which comes after its page), no notice comes, however long it
 *  stays open, and it still shows what it did. */
export async function staysQuiet(page, shows) {
  await page.locator('[data-page="loading"], [data-replay="loading"]').first().waitFor(GONE)
  await page.clock.fastForward(LOST_MS)
  await drawn(page)
  for (const said of Object.values(SAYS)) assert.equal(await page.getByText(said).count(), 0, said)
  assert.ok(await shows(page).first().isVisible(), "what it showed")
}
