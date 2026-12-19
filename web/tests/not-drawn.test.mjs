// A page that draws nothing isn't left blank (index.html #not-drawn): when its files don't come, or fail, or one of its
// scripts throws, some words show once the root has stayed empty for as long as a page waits without a word
// (src/lib/slow.ts SLOW_MS), not only drawn but painted, and not read out before. They take no script, and no
// stylesheet. On a page that is drawn they never show. In Chromium, and in WebKit where it is installed, against the
// built app; in every browser: tests/browser/dashboard_matrix.py (silent-files, silent-styles, no-files). How the page
// asks for those files: index-files.test.mjs.
// Usage: node --test tests/
import assert from "node:assert/strict"
import { SLOW_MS } from "../src/lib/slow.ts"
import { inBrowsers, openTab, sample } from "./app.mjs"
import { onError } from "./look.mjs"
import { SHOWN, heading, silentServer } from "./silent-server.mjs"

const NAME = sample("../../../../agentcake/data/product").name
const inEachBrowser = inBrowsers()
const words = (page) => page.locator("#not-drawn span")

/** The words' wait, as the page has it: how long it is, whether they show (and are there for a screen reader) right
 *  before its end, and then, and whether the browser has painted anything by then. */
async function theirWait(page) {
  await page.waitForFunction(() => document.getAnimations().some((animation) => animation.animationName === "not-drawn"), undefined, SHOWN)
  const wait = await words(page).evaluate((el) => {
    const animation = document.getAnimations().find((one) => one.animationName === "not-drawn"), { delay } = animation.effect.getComputedTiming()
    const showsAt = (ms) => { animation.currentTime = ms; return el.checkVisibility({ visibilityProperty: true }) }
    return { delay, before: showsAt(delay - 1), then: showsAt(delay) }
  })
  const painted = await page.waitForFunction(() => performance.getEntriesByName("first-contentful-paint").length, undefined, SHOWN).then(() => true, () => false)
  return { ...wait, painted }
}

const FILES = "**/assets/*", THROWS = "it throws as it draws"
const held = (glob) => async (page) => (await silentServer(page, glob)).holds()
/** What keeps a page from being drawn. */
const BROKEN = {
  "its scripts don't come": held(`${FILES}.js`),
  "its stylesheet doesn't come": held(`${FILES}.css`),
  "none of its files comes": held(FILES),
  "none of its files is there": (page) => page.route(FILES, (route) => route.fulfill({ status: 404, body: "" })),
  "its script throws": (page) => page.route("**/assets/main-*.js", (route) => route.fulfill({ contentType: "text/javascript", body: 'throw new Error("broken")' })),
  [THROWS]: (page) => page.route("**/api/setup", (route) => route.fulfill({ json: {} })),
}
for (const [what, breaks] of Object.entries(BROKEN)) {
  inEachBrowser(`a page says so when ${what}, after the same limit`, async (on) => {
    const tab = await openTab(on), { page } = tab
    try {
      await breaks(page)
      const thrown = what === THROWS && page.waitForEvent("pageerror", SHOWN) // until then it shows what it loads
      await page.goto(on.url("#/"), { waitUntil: "commit" })
      await thrown
      assert.deepEqual(await theirWait(page), { before: false, delay: SLOW_MS, then: true, painted: true })
      assert.ok((await words(page).innerText()).startsWith(`${NAME} is taking longer than usual to load. If nothing changes, reload the page.`))
    } finally { await tab.close() }
  })
}

for (const [where, policy] of [["", null], [", nor behind a proxy that forbids styles in the page itself", "style-src 'self'"]]) {
  inEachBrowser(`a page that is drawn never says so${where}`, async (on) => {
    const tab = await openTab(on), { page } = tab, errors = []
    onError(page, (message) => errors.push(message))
    await page.addInitScript(() => { window.kept = []; document.addEventListener("securitypolicyviolation", (event) => window.kept.push(event.blockedURI)) })
    try {
      if (policy) {
        await page.route("**/index.html", async (route) => {
          const response = await route.fetch()
          await route.fulfill({ response, headers: { ...response.headers(), "content-security-policy": policy } })
        })
      }
      await page.goto(on.url("#/"))
      await heading("Connect your website")(page).waitFor(SHOWN)
      assert.deepEqual([await words(page).evaluate((el) => el.checkVisibility()), errors], [false, []])
      assert.equal((await page.evaluate(() => window.kept)).includes("inline"), Boolean(policy), "its own style is kept from it")
    } finally { await tab.close() }
  })
}
