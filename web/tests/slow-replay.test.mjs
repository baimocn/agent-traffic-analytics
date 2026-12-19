// A server that doesn't answer what a replay reads, its chunks and the player's two files (DESIGN.md §6.3, §6.4), in
// Chromium against the built app and the recorded samples. Once the limit has passed (src/lib/slow.ts SLOW_MS), the
// stage says that it takes longer than usual, with Try again, as the replay opens, as playback gets to a part that
// isn't in, and as the replay is moved to one, playing or paused. Try again asks only for what isn't in, and the replay
// goes on where it was. A script that was asked for twice counts whichever of the two comes. A replay whose stylesheet
// fails plays without it. That what the stage says is drawn in Safari too: slow-safari.test.mjs.
// Usage: node --test tests/
import assert from "node:assert/strict"
import { after, before, test } from "node:test"
import { SLOW_MS } from "../src/lib/slow.ts"
import { WORDS } from "../src/lib/words.ts"
import { startApp } from "./app.mjs"
import { GONE, SAYS, SHOWN, button, drawn, open, silentServer, staysQuiet, until } from "./silent-server.mjs"

const ONE_TAB = "6e0f-13", TWO_TABS = "4c2d-71"
const CHUNKS = "**/replay?*", SCRIPT = "**/static/rrweb-player.umd.cjs*", STYLES = "**/static/rrweb-player.css*"
const ready = (page) => page.locator('[data-replay="ready"]')
/** What only the last part of ONE_TAB's replay draws: the shop's checkout. */
const last = (page) => page.frameLocator(".cake-replay iframe").getByText("Place order")
const playhead = (page) => page.getAttribute("[role=slider]", "aria-valuenow").then(Number)

let app
before(async () => { app = await startApp() })
after(() => app?.close())

/** The sessions' page, its replay's requests to `glob` held from the start. */
async function opening(id, glob) {
  const tab = await open(app), asked = await silentServer(tab.page, glob)
  asked.holds()
  await tab.page.goto(app.url(`#/sessions/${id}`))
  await tab.page.getByText(WORDS.replayLoading, { exact: true }).waitFor(SHOWN)
  return { ...tab, asked }
}

const OPENINGS = [
  { what: "a replay's first chunks", id: ONE_TAB, glob: CHUNKS, requests: 2, cancels: true },
  { what: "the first chunks of one of two tabs", id: TWO_TABS, glob: CHUNKS, requests: 5, cancels: true }, // it opens in the middle of its tab
  { what: "the player's script", id: ONE_TAB, glob: SCRIPT, requests: 1 }, // a page can't call a file of its own back
  { what: "the player's stylesheet", id: ONE_TAB, glob: STYLES, requests: 1 },
]
for (const { what, id, glob, requests, cancels } of OPENINGS) {
  test(`${what}, not answered: past the limit the stage says so, and a late answer shows the replay`, async () => {
    const tab = await opening(id, glob), { page, asked } = tab
    try {
      await until(page, () => asked.taken.length === requests, `${requests} asked for`)
      assert.equal(await page.getByText(SAYS.loading).count(), 0)
      await page.clock.fastForward(SLOW_MS)
      await page.getByText(SAYS.loading).waitFor(SHOWN)
      assert.deepEqual([asked.taken.length, asked.cancelled.length], [requests, 0], "each stays on its way")
      await asked.answers()
      await ready(page).waitFor(SHOWN)
      await staysQuiet(page, ready)
      assert.equal(asked.repeats(), 0)
    } finally { await tab.close() }
  })

  test(`${what}, not answered: Try again asks for what isn't in, and nothing else, until the replay shows`, async () => {
    const tab = await opening(id, glob), { page, asked } = tab
    try {
      await until(page, () => asked.taken.length === requests, `${requests} asked for`)
      const before = [...tab.requests]
      await page.clock.fastForward(SLOW_MS)
      await button(page, "Try again").click()
      await page.getByText(SAYS.loading).waitFor(GONE)
      await until(page, () => asked.taken.length === 2 * requests, "each is asked for once more")
      if (cancels) await until(page, () => asked.cancelled.length === requests, "and the first ones are given up")
      asked.recovers()
      await page.clock.fastForward(SLOW_MS)
      await button(page, "Try again").click()
      await ready(page).waitFor(SHOWN)
      assert.deepEqual(tab.requests.slice(before.length).filter((url) => before.includes(url) && !asked.sent.includes(url)), [], "nothing that is in is asked for again")
      await staysQuiet(page, ready)
    } finally { await tab.close() }
  })
}

test("the player's script that comes after Try again asked for another counts, though the other never comes", async () => {
  const tab = await opening(ONE_TAB, SCRIPT), { page, asked } = tab
  try {
    await page.clock.fastForward(SLOW_MS)
    await button(page, "Try again").click()
    await until(page, () => asked.taken.length === 2, "another is asked for")
    await asked.reply(asked.taken[0])
    await ready(page).waitFor(SHOWN)
    await staysQuiet(page, ready)
  } finally { await tab.close() }
})

const FAILS = { answer: { status: 502, body: "" } }
for (const stylesToo of [false, true]) {
  test(`the player's script${stylesToo ? " and stylesheet fail" : " fails"}: the stage says so, and Try again asks for what isn't in`, async () => {
    const tab = await open(app), { page } = tab
    try {
      const script = await silentServer(page, SCRIPT, FAILS), styles = await silentServer(page, STYLES, stylesToo ? FAILS : {})
      await page.goto(app.url(`#/sessions/${ONE_TAB}`))
      await page.getByText("The replay player didn't load.").waitFor(SHOWN)
      await until(page, () => styles.sent.length === 1, "the stylesheet is asked for too")
      if (!stylesToo) await page.waitForFunction(() => [...document.styleSheets].some((sheet) => sheet.href?.includes("rrweb-player")), undefined, { ...SHOWN, polling: 100 })
      script.says(undefined)
      styles.says(undefined)
      await button(page, "Try again").click()
      await ready(page).waitFor(SHOWN)
      assert.deepEqual([script.sent.length, styles.sent.length], [2, stylesToo ? 2 : 1])
    } finally { await tab.close() }
  })
}

test("the player's stylesheet fails: the replay plays without it, and the next one asks for it again", async () => {
  const tab = await open(app), { page } = tab
  try {
    const styles = await silentServer(page, STYLES, FAILS)
    await page.goto(app.url(`#/sessions/${ONE_TAB}`))
    await ready(page).waitFor(SHOWN)
    await page.getByRole("slider").press("End")
    await last(page).waitFor(SHOWN)
    assert.equal(styles.sent.length, 1)
    styles.says(undefined)
    await page.goto(app.url(`#/sessions/${TWO_TABS}`))
    await page.locator("[data-stage-tab]").waitFor(SHOWN)
    await ready(page).waitFor(SHOWN)
    assert.equal(styles.sent.length, 2)
  } finally { await tab.close() }
})

/** Notes in the page how far back its playhead has been since. */
const noteLowest = (page) => page.evaluate(() => {
  const slider = document.querySelector("[role=slider]"), at = () => Number(slider.getAttribute("aria-valuenow"))
  window.lowest = at()
  new MutationObserver(() => { window.lowest = Math.min(window.lowest, at()) }).observe(slider, { attributes: true, attributeFilter: ["aria-valuenow"] })
})

test("playback that gets to a part that doesn't come: the stage says so past the limit, and Try again asks for that part and plays on from there", async () => {
  const tab = await open(app), { page } = tab
  try {
    const asked = await silentServer(page, "**/replay?chunk=2*"), others = []
    asked.holds()
    await page.goto(app.url(`#/sessions/${ONE_TAB}`))
    await ready(page).waitFor(SHOWN)
    await page.getByRole("radio", { name: "4×" }).click()
    await button(page, "Play").click()
    for (let passed = 0; !(await page.getByText(WORDS.replayWaiting).count()); passed++) {
      assert.ok(passed < 60, "playback gets to the part that doesn't come")
      await page.clock.runFor(1000)
    }
    const at = await playhead(page)
    await noteLowest(page)
    await page.clock.fastForward(SLOW_MS)
    await page.getByText(SAYS.loading).waitFor(SHOWN)
    asked.recovers()
    page.on("request", (request) => others.push(new URL(request.url()).search))
    await button(page, "Try again").click()
    await page.getByText(SAYS.loading).waitFor(GONE)
    await page.waitForFunction((was) => Number(document.querySelector("[role=slider]").getAttribute("aria-valuenow")) > was, at, SHOWN)
    assert.equal(others[0], "?chunk=2")
    assert.equal(new Set(others).size, others.length, `each part once: ${others}`)
    assert.ok(!others.some((asked) => /chunk=[01]$/.test(asked)), `none that is in: ${others}`)
    assert.equal(await page.evaluate(() => window.lowest), at, "from there, not from the start")
    assert.equal(asked.cancelled.length, 1)
    assert.ok(await button(page, "Pause").isVisible(), "it plays")
  } finally { await tab.close() }
})

for (const play of [false, true]) {
  test(`a replay moved, ${play ? "playing" : "paused"}, to a part that doesn't come: the stage says so past the limit, and Try again brings it`, async () => {
    const tab = await open(app), { page } = tab
    try {
      const asked = await silentServer(page, "**/replay?chunk=4*"), slider = page.getByRole("slider")
      asked.holds()
      await page.goto(app.url(`#/sessions/${ONE_TAB}`))
      await ready(page).waitFor(SHOWN)
      if (play) await button(page, "Play").click()
      await slider.press("End")
      await until(page, () => asked.taken.length === 1, "the last part is asked for")
      await page.clock.fastForward(SLOW_MS)
      await page.getByText(SAYS.loading).waitFor(SHOWN)
      assert.equal(await page.getByText(WORDS.replayWaiting).count() + await last(page).count(), 0)
      const at = await playhead(page)
      asked.recovers()
      await button(page, "Try again").click()
      await page.getByText(SAYS.loading).waitFor(GONE)
      await last(page).waitFor(SHOWN)
      await until(page, () => asked.cancelled.length === 1, "the first request is given up")
      assert.equal(asked.sent.length, 2)
      await staysQuiet(page, last)
      assert.equal(await playhead(page), at)
    } finally { await tab.close() }
  })
}

test("a replay moved to a part that doesn't come, then paused or back to one that is in: it waits as long as it is there", async () => {
  const tab = await open(app), { page } = tab
  try {
    const asked = await silentServer(page, "**/replay?chunk=4*"), slider = page.getByRole("slider")
    asked.holds()
    await page.goto(app.url(`#/sessions/${ONE_TAB}`))
    await ready(page).waitFor(SHOWN)
    await button(page, "Play").click()
    await slider.press("End")
    await until(page, () => asked.taken.length === 1, "the last part is asked for")
    await button(page, "Pause").click()
    await page.clock.fastForward(SLOW_MS)
    await page.getByText(SAYS.loading).waitFor(SHOWN)
    await slider.press("Home")
    await page.getByText(SAYS.loading).waitFor(GONE)
    await staysQuiet(page, ready)
  } finally { await tab.close() }
})

test("a replay moved on to another part that doesn't come: the stage says so once that has taken long", async () => {
  const tab = await open(app), { page } = tab
  try {
    const asked = await silentServer(page, "**/replay?chunk={3,4}*"), slider = page.getByRole("slider")
    asked.holds()
    await page.goto(app.url(`#/sessions/${ONE_TAB}`))
    await ready(page).waitFor(SHOWN)
    await slider.press("End")
    await until(page, () => asked.taken.length, "a part that isn't in is asked for")
    await page.clock.fastForward(SLOW_MS * 0.9)
    await slider.press("ArrowLeft")
    await drawn(page)
    await page.clock.fastForward(SLOW_MS * 0.2)
    await drawn(page)
    assert.equal(await page.getByText(SAYS.loading).count(), 0, "the second move hasn't taken long yet")
    await page.clock.fastForward(SLOW_MS * 0.8)
    await page.getByText(SAYS.loading).waitFor(SHOWN)
    await slider.press("ArrowLeft")
    await page.getByText(SAYS.loading).waitFor(GONE)
  } finally { await tab.close() }
})
