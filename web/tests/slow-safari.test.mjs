// What a page does while something takes long (DESIGN.md §6.3, §6.4) where Safari's engine, WebKit, does otherwise than
// Chromium; in both, against the built app. The rest: slow.test.mjs, slow-changes.test.mjs, slow-replay.test.mjs.
// Usage: node --test tests/
import assert from "node:assert/strict"
import { SLOW_MS } from "../src/lib/slow.ts"
import { WORDS } from "../src/lib/words.ts"
import { inBrowsers } from "./app.mjs"
import { SAYS, SHOWN, button, open, silentServer, until } from "./silent-server.mjs"

const SESSION = "#/sessions/6e0f-13"
const inEach = inBrowsers()

/** Notes in the page whether an element that says `said` came into view (window.drawn), without a layout of its own. */
const noteDrawn = (page, said) => page.addInitScript((said) => {
  const seen = new IntersectionObserver((entries) => { window.drawn ||= entries.some((entry) => entry.isIntersecting) })
  new MutationObserver(() => {
    const words = [...document.querySelectorAll("[role=status] span")].find((el) => el.textContent === said)
    if (words) seen.observe(words)
  }).observe(document, { childList: true, subtree: true })
}, said)

// WebKit draws nothing that is added to a page while a stylesheet that a script added to its <head>, one that applies to
// it, is on its way. Whatever asks for the page's layout would make it draw (waitFor(), a screenshot, a click): not once
// the words are there.
inEach("what the stage says of a player's stylesheet that doesn't come is drawn, and one that comes late applies", async (app) => {
  const tab = await open(app), { page } = tab
  try {
    await noteDrawn(page, SAYS.loading)
    const asked = await silentServer(page, "**/static/rrweb-player.css*")
    asked.holds()
    await page.goto(app.url(SESSION))
    await page.getByText(WORDS.replayLoading, { exact: true }).waitFor(SHOWN)
    await until(page, () => asked.taken.length, "the stylesheet is asked for")
    await page.clock.fastForward(SLOW_MS)
    await page.waitForFunction(() => window.drawn, undefined, { ...SHOWN, polling: 100 })
    await asked.answers()
    await page.locator('[data-replay="ready"]').waitFor(SHOWN)
    assert.equal(await page.locator(".rr-player__frame").evaluate((el) => getComputedStyle(el).overflow), "hidden", "a rule of the player's stylesheet")
    assert.equal(asked.sent.length, 1)
  } finally { await tab.close() }
})

// A button that is turned off as it is pressed loses the keyboard; WebKit then goes on in the page behind the dialog.
for (const [what, route, open_, press] of [["a session", SESSION, WORDS.deleteSession.action, WORDS.deleteSession.action], ["all data", "#/settings", "Delete all data", "Delete"]]) {
  inEach(`the deletion of ${what}, on its way: the keyboard stays in its dialog`, async (app) => {
    const tab = await open(app), { page } = tab, dialog = page.getByRole("dialog")
    try {
      const asked = await silentServer(page, "**/api/delete", { method: "POST" })
      asked.holds()
      await page.goto(app.url(route))
      await button(page, open_).click()
      await button(dialog, press).press("Enter")
      await until(page, () => asked.taken.length, "the press is sent")
      for (let presses = 0; presses < 3; presses++) {
        assert.ok(await dialog.evaluate((el) => el.contains(document.activeElement)), `after Tab pressed ${presses} times`)
        await page.keyboard.press("Tab")
      }
    } finally { await tab.close() }
  })
}
