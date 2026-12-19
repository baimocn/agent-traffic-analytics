// The pages' own fonts (src/lib/fonts.ts, DESIGN.md §4), in Chromium, and in WebKit where Playwright's WebKit is installed
// (npx playwright-core install webkit), against the built app: nothing waits for a font, so the page draws while its own
// fonts and other faces never come; somebody else's font named Inter changes nothing on the page, whether it never loads
// or holds other letters; index.html asks for the three files right after its scripts and its stylesheet, before those
// are in, each is asked for once, and none is preloaded for nothing; fonts that failed come with the page's next load;
// and when the fonts come after the charts are drawn, every chart measures its labels again and ends up as it is with
// the fonts there from the start.
// tests/browser/dashboard_matrix.py opens the dashboard at a web address the same way, in Firefox and as phones too.
// Usage: node --test tests/
import assert from "node:assert/strict"
import { readdirSync } from "node:fs"
import path from "node:path"
import { fileURLToPath } from "node:url"
import { WORDS, metricName } from "../src/lib/words.ts"
import { inBrowsers, openTab, sample } from "./app.mjs"
import { charts, difference, differs, fontsIn, headings, pickMetric, settled } from "./look.mjs"

const WAIT_MS = 15000
const UNUSED_MS = 5000 // Chromium warns about a preload nothing has used a few seconds after the load event
const ROUTE = "#/dashboard"
const STYLES = ["minimal", "cake"]
const FONTS = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "src", "assets", "fonts")
/** The font files, as the sources name them; the build adds a hash to each. */
const FILES = readdirSync(FONTS).filter((file) => file.endsWith(".ttf")).sort()
const setup = sample("setup")
const RECORDED = { ...setup, recorded: { sessions: 9, site: 9, agent: 4 } }
/** A fallback font three times as wide as any real one: a size that was measured in it shows. */
const WIDE = '@font-face { font-family: "Wide"; src: local("Arial"), local("Liberation Sans"), local("DejaVu Sans"); size-adjust: 300%; }'

const inEachBrowser = inBrowsers()

/** The source's name of a font file the page asks for, "Inter-Variable.ttf"; undefined for any other file. */
const fontFile = (request) => FILES.find((file) => new URL(request.url()).pathname.split("/").pop().startsWith(file.replace(".ttf", "-")))

/** The dashboard in a fresh tab, both its charts drawn. prepare: what to set on the tab's page before it opens. */
async function open(on, { prepare, ...look } = {}) {
  const tab = await openTab(on, look)
  await tab.page.route("**/api/setup", (route) => route.fulfill({ json: RECORDED }))
  await prepare?.(tab.page)
  await tab.page.goto(on.url(ROUTE), { waitUntil: "commit" }) // the load event waits for the fonts
  for (const drawn of [".recharts-bar-rectangle path", ".recharts-xAxis-tick-labels text"]) await tab.page.locator(drawn).first().waitFor({ timeout: WAIT_MS })
  return tab
}

/** The pages' own font files are answered once `come` resolves. */
const holdFonts = (page, come) => page.route("**/assets/*.ttf", async (route) => { await come; await route.continue().catch(() => {}) })
/** Both charts show Active time spent, whose values recharts measures itself: "12 min" takes two lines where it thinks
 *  they have no room for it. */
const pickActiveTime = (page) => pickMetric(page, [WORDS.agentsChart, WORDS.trends], metricName(WORDS.activeTime), WAIT_MS)

/** Faces named Inter that are not the pages': a script's, as in the report of the blank page, and another stylesheet's. */
function foreignInter() {
  document.fonts.add(new FontFace("Inter", "url(/foreign-script.ttf)"))
  const sheet = new CSSStyleSheet()
  sheet.replaceSync(["400", "700"].map((weight) => `@font-face { font-family: "Inter"; font-weight: ${weight}; src: url("/foreign-${weight}.ttf"); }`).join("\n"))
  document.adoptedStyleSheets = [...document.adoptedStyleSheets, sheet]
}

inEachBrowser("the page draws at once while neither its own fonts nor somebody else's ever come, and waits for no timer", async (on) => {
  const tab = await open(on, { prepare: async (page) => {
    await page.clock.install()
    await page.clock.pauseAt(Date.now() + 60_000) // no timer fires from here on: a wait with a time limit would never end
    await holdFonts(page, new Promise(() => {}))
    await page.route("**/foreign-*", () => {})
    await page.addInitScript(foreignInter)
  } })
  try {
    const own = await tab.page.evaluate(() => [...document.fonts].filter((face) => /AgentCake /.test(face.family)).map(({ status, display }) => [status === "loaded", display]))
    assert.deepEqual(own, FILES.map(() => [false, "swap"])) // swap: the text shows in the fallback font meanwhile
  } finally { await tab.close() }
})

for (const [what, answer] of [["never loads", () => {}], ["holds other letters", (route) => route.fulfill({ path: path.join(FONTS, "Fredoka-Variable.ttf"), contentType: "font/ttf" })]]) {
  inEachBrowser(`somebody else's font named Inter that ${what} changes nothing on the page`, async (on) => {
    const plain = await open(on), foreign = await open(on, { prepare: async (page) => {
      await page.route("**/foreign-*", answer)
      await page.addInitScript(foreignInter)
    } })
    try {
      for (const { page } of [plain, foreign]) await fontsIn(page, FILES.length, WAIT_MS)
      const others = await foreign.page.evaluate(() => { // asked for, as the text of whoever brought them would ask
        const faces = [...document.fonts].filter((face) => /^"?Inter"?$/.test(face.family))
        for (const face of faces) face.load().catch(() => {})
        return faces.length
      })
      assert.equal(others, 3)
      if (what !== "never loads") await foreign.page.waitForFunction(() => Promise.all([...document.fonts].map((face) => face.load())).then(() => true), null, { timeout: WAIT_MS })
      for (const read of [headings, charts]) assert.equal(await differs(foreign.page, read, await settled(plain.page, read, WAIT_MS), WAIT_MS), null)
    } finally { await plain.close(); await foreign.close() }
  })
}

inEachBrowser("the page asks for its fonts after its scripts and its stylesheet, before those are in, and for each only once; no preload goes unused, in either style", async (on) => {
  const tabs = await Promise.all(STYLES.map(async (style) => {
    const asked = [], said = [], before = []
    let all
    const allAsked = new Promise((resolve) => { all = resolve })
    const tab = await open(on, { style, prepare: async (page) => {
      page.on("console", (message) => { if (["warning", "error"].includes(message.type())) said.push(message.text()) })
      await page.route("**/assets/*", async (route) => {
        const file = fontFile(route.request())
        if (file) asked.push(file)
        else if (!asked.length) before.push(route.request().url())
        if (new Set(asked).size === FILES.length) all()
        if (!file) await allAsked
        await route.continue()
      })
    } })
    await tab.page.waitForLoadState("load")
    const needed = await tab.page.locator('script[src], link[rel="stylesheet"]').evaluateAll((els) => els.map((el) => el.src || el.href))
    return { tab, asked, said, before, needed }
  }))
  try {
    await tabs[0].tab.page.waitForTimeout(UNUSED_MS)
    for (const [i, { asked, said, before, needed }] of tabs.entries()) {
      assert.deepEqual({ asked: asked.sort(), said }, { asked: FILES, said: [] }, STYLES[i])
      assert.ok(needed.length > 2)
      assert.deepEqual(before.sort(), needed.sort(), `${STYLES[i]}: what it asks for before its first font`)
    }
  } finally { for (const { tab } of tabs) await tab.close() }
})

inEachBrowser("fonts that failed come when the page is loaded again", async (on) => { // Safari keeps a preload that failed (tokens.css)
  const files = /\/assets\/[^/?]+\.ttf/, fails = (route) => route.fulfill({ status: 502, body: "" })
  const tab = await open(on, { prepare: (page) => page.route(files, fails) }), { page } = tab
  try {
    const came = await page.evaluate(() => Promise.allSettled([...document.fonts].map((face) => face.load())).then((all) => all.map(({ status }) => status)))
    assert.deepEqual(came, FILES.map(() => "rejected"))
    await page.unroute(files, fails)
    await page.reload({ waitUntil: "commit" })
    await page.locator(".recharts-bar-rectangle path").first().waitFor({ timeout: WAIT_MS })
    await fontsIn(page, FILES.length, WAIT_MS)
  } finally { await tab.close() }
})

inEachBrowser("a browser without document.fonts opens the page all the same", async (on) => {
  const tab = await open(on, { prepare: (page) => page.addInitScript(() => { Object.defineProperty(document, "fonts", { value: undefined }) }) })
  try {
    assert.equal(await tab.page.evaluate(() => document.fonts), undefined)
  } finally { await tab.close() }
})

for (const style of STYLES) for (const width of [1280, 390]) {
  inEachBrowser(`fonts that come after the charts are drawn: every chart measures its labels again (${style}, ${width} wide)`, async (on) => {
    let come
    const held = new Promise((resolve) => { come = resolve })
    const wideFallback = (page) => page.route("**/assets/*.css", async (route) => {
      const response = await route.fetch(), css = await response.text(), fallback = /ui-rounded,\s*system-ui|system-ui/g
      assert.match(css, fallback)
      await route.fulfill({ response, body: css.replace(fallback, '"Wide"') + WIDE })
    })
    const inTime = await open(on, { style, width, prepare: wideFallback })
    const late = await open(on, { style, width, prepare: async (page) => { await wideFallback(page); await holdFonts(page, held) } })
    try {
      await fontsIn(inTime.page, FILES.length, WAIT_MS)
      for (const { page } of [inTime, late]) await pickActiveTime(page)
      const [expected, first] = await Promise.all([inTime, late].map(({ page }) => settled(page, charts, WAIT_MS)))
      for (const block of [0, 1]) { // Top agents and Trends
        const [there, before] = [expected, first].map((all) => all.filter((place) => place.block === block))
        assert.ok(there.length && before.length)
        assert.notEqual(difference(before, there), null, `chart ${block + 1} is drawn in the fallback font first`)
      }
      come()
      assert.equal(await differs(late.page, charts, expected, WAIT_MS), null)
    } finally { await inTime.close(); await late.close() }
  })
}
