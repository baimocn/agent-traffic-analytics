// A server that takes what a page changes (a login, an account, a setting, a deletion) and doesn't answer (DESIGN.md
// §6.3), in Chromium against the built app: once the limit has passed the page says so where it is seen, and offers
// Reload page, never Try again, as the change may have worked. It sends nothing a second time, and an answer that comes
// late goes on as usual: it puts back nothing that was changed, or typed, since. What the pages read: slow.test.mjs.
// Usage: node --test tests/
import assert from "node:assert/strict"
import { after, before, test } from "node:test"
import { DASHBOARD_NAME } from "../scripts/shots.mjs"
import { LOST_MS, SLOW_MS } from "../src/lib/slow.ts"
import { WORDS } from "../src/lib/words.ts"
import { sample, startApp } from "./app.mjs"
import { GONE, SAYS, SHOWN, button, css, drawn, heading, inView, open, silentServer, staysQuiet, text, until } from "./silent-server.mjs"

const NAME = sample("../../../../agentcake/data/product").name
const SETTINGS = sample("settings"), DETAIL = sample("session")
const { email: EMAIL, password: PASSWORD } = sample("login-payload")
const RESET = "Run the command on the server."
const loggedOut = { "**/api/login": { logged_in: false, password_set: true, reset: RESET } }
const loggedIn = { "**/api/login": { logged_in: true, password_set: true, email: EMAIL, reset: RESET } }
const noAccount = (registered) => ({ "**/api/login": { ...sample("register"), logged_in: false, password_set: false, registered } })

let app
before(async () => { app = await startApp() })
after(() => app?.close())

/** A page of the dashboard at a web address. */
const atWeb = (route) => app.url(route).replace("//127.0.0.1:", `//${DASHBOARD_NAME}:`)
const fillAndPress = (press) => async (page) => {
  await page.getByLabel("Email address").fill(EMAIL)
  if (press !== "Register and continue") await page.getByLabel("Password", { exact: true }).fill(PASSWORD)
  await button(page, press).click()
}

/** What the pages change: how a press sends it, the answer it waits for, and what shows once that comes; says: what the
 *  page says of it meanwhile; left: what a deletion says when it left something to clean up. */
const WRITES = [
  { what: "a login", at: () => atWeb("#/settings"), answers: loggedOut, glob: "**/api/login", answer: { json: { logged_in: true } }, act: fillAndPress("Log in"), done: heading("Settings", 1) },
  { what: "an account", at: () => atWeb("#/settings"), answers: noAccount(true), glob: "**/api/signup", answer: { json: { logged_in: true } }, act: fillAndPress("Create account"), done: heading("Settings", 1) },
  { what: "an account with the registration", at: () => atWeb("#/settings"), answers: { ...noAccount(false), "**/api/register": sample("register") }, glob: "**/api/signup", answer: { json: { logged_in: true } }, act: fillAndPress("Create account"), done: heading("Settings", 1) },
  { what: "the registration", at: () => app.url("#/settings"), answers: { "**/api/register": sample("register/first-run") }, glob: "**/api/register", answer: { json: sample("register") }, act: fillAndPress("Register and continue"), done: heading("Settings", 1) },
  { what: "a password", at: () => atWeb("#/settings"), answers: loggedIn, glob: "**/api/password", answer: { json: { logged_in: true } },
    act: async (page) => { await page.getByLabel("Current password").fill(PASSWORD); await page.getByLabel("New password").fill(`${PASSWORD}-2`); await button(page, "Change password").click() }, done: text(WORDS.account.changed) },
  { what: "Log out", at: () => atWeb("#/settings"), answers: loggedIn, glob: "**/api/logout", answer: { json: { logged_in: false } },
    act: (page) => button(page, "Log out").click(), done: heading(`Log in to ${NAME}`, 1) },
  { what: "a setting", at: () => app.url("#/settings"), glob: "**/api/settings", answer: { json: { ...SETTINGS, hook_dom: true } },
    act: (page) => page.getByRole("switch", { name: "Extra automation detection" }).click(), done: css('[role="switch"][aria-label="Extra automation detection"][data-state="checked"]') },
  { what: "the website's address", at: () => app.url("#/"), glob: "**/api/settings", answer: { json: { ...SETTINGS, site_domain: "new.example" } },
    act: async (page) => { await button(page, "Install manually").click(); await page.getByLabel("Website domain").fill("new.example"); await button(page, "Save").click() }, done: text("new.example") },
  { what: "the deletion of a session", at: () => app.url(`#/sessions/${DETAIL.session.id}`), glob: "**/api/delete", answer: { json: { sessions: [{ found: true }], database: { error: null, log_cleared: true }, backups: [], log_lines: 0 } },
    act: async (page) => { await button(page, WORDS.deleteSession.action).click(); await button(page.getByRole("dialog"), WORDS.deleteSession.action).click() }, done: heading(WORDS.sessionsPage, 1),
    says: SAYS.deletion, left: WORDS.deleteSession.cleanup },
  { what: "the deletion of all data", at: () => app.url("#/settings"), glob: "**/api/delete", answer: { json: { sessions: [], database: { error: null, log_cleared: true }, backups: [], log_lines: 0 } },
    act: async (page) => { await button(page, "Delete all data").click(); await button(page.getByRole("dialog"), "Delete").click() }, done: heading("Settings", 1), // behind the dialog till then
    says: SAYS.deletion, left: WORDS.deleteAll.cleanup },
]
for (const { what, at, answers, glob, answer, act, done, says = SAYS.change } of WRITES) {
  test(`${what}, not answered: past the limit the page says so, sends nothing again, and a late answer goes on as usual`, async () => {
    const tab = await open(app, { answers }), { page } = tab
    try {
      const asked = await silentServer(page, glob, { method: "POST", answer })
      asked.holds()
      await page.goto(at())
      await act(page)
      await until(page, () => asked.taken.length, "the press is sent")
      assert.equal(await page.getByText(says).count(), 0)
      await page.clock.fastForward(SLOW_MS)
      await page.getByText(says).waitFor(SHOWN)
      assert.ok(await button(page, SAYS.reload).isVisible())
      assert.equal(await button(page, "Try again").count(), 0)
      await page.clock.fastForward(LOST_MS)
      assert.equal(asked.cancelled.length, 0, "it stays on its way, for as long as it takes")
      assert.equal(await done(page).count(), 0)
      await asked.answers()
      await done(page).waitFor(SHOWN)
      await staysQuiet(page, done)
      assert.equal(asked.sent.length, 1)
    } finally { await tab.close() }
  })
}

test("Reload page, at a change that isn't answered, opens the page again and sends the change no second time", async () => {
  const tab = await open(app, { answers: loggedOut }), { page } = tab
  try {
    const asked = await silentServer(page, "**/api/login", { method: "POST" })
    asked.holds()
    await page.goto(atWeb("#/settings"))
    await WRITES[0].act(page)
    await page.clock.fastForward(SLOW_MS)
    await page.evaluate(() => { window.before = true })
    await button(page, SAYS.reload).click()
    await page.waitForFunction(() => !window.before, undefined, SHOWN)
    await heading(`Log in to ${NAME}`, 1)(page).waitFor(SHOWN)
    assert.equal(await page.getByLabel("Email address").inputValue(), "")
    assert.equal(await page.getByText(SAYS.change).count(), 0)
    assert.equal(asked.sent.length, 1)
  } finally { await tab.close() }
})

for (const { what, at, glob, act, left } of WRITES.filter((write) => write.left)) {
  test(`${what}, on its way: nothing closes its dialog, which then says what is left to clean up`, async () => {
    const tab = await open(app), { page } = tab, dialog = page.getByRole("dialog")
    try {
      const asked = await silentServer(page, glob, { method: "POST", answer: { json: { sessions: [{ found: true }], database: { error: "locked", log_cleared: true }, backups: [], log_lines: 0 } } })
      asked.holds()
      await page.goto(at())
      await act(page)
      await until(page, () => asked.taken.length, "the press is sent")
      assert.ok(await button(dialog, "Cancel").isDisabled())
      assert.equal(await button(dialog, "Close").count(), 0)
      await page.keyboard.press("Escape")
      await page.mouse.click(5, 5) // beside the dialog
      await page.clock.fastForward(SLOW_MS)
      await dialog.getByText(SAYS.deletion).waitFor(SHOWN)
      await asked.answers()
      await dialog.getByText(left).waitFor(SHOWN)
      await button(dialog, "Cancel").click()
      await dialog.waitFor(GONE)
    } finally { await tab.close() }
  })
}

test("the website's address, on its way: Save is off, Enter sends nothing, and what is typed meanwhile stays", async () => {
  const tab = await open(app), { page } = tab, field = page.getByLabel("Website domain")
  try {
    const asked = await silentServer(page, "**/api/settings", { method: "POST", answer: { json: { ...SETTINGS, site_domain: "new.example" } } })
    asked.holds()
    await page.goto(app.url("#/"))
    await button(page, "Install manually").click()
    await field.fill("new.example")
    await field.press("Enter")
    await until(page, () => asked.taken.length, "Enter sends it")
    assert.ok(await button(page, "Save").isDisabled())
    await field.fill("newer.example")
    await field.press("Enter")
    await asked.answers()
    await page.locator("header").getByText("new.example").waitFor(SHOWN)
    assert.equal(await field.inputValue(), "newer.example")
    assert.ok(await button(page, "Save").isEnabled())
    assert.equal(asked.sent.length, 1)
  } finally { await tab.close() }
})

for (const { what, at, glob, act } of WRITES.filter((write) => write.glob === "**/api/settings")) {
  test(`${what}, refused and then changed again: the error doesn't stand for the new change`, async () => {
    const tab = await open(app), { page } = tab, error = page.getByText("Not now.")
    try {
      const asked = await silentServer(page, glob, { method: "POST", answer: { status: 503, json: { error: "Not now." } } })
      await page.goto(at())
      await act(page)
      await error.waitFor(SHOWN)
      asked.holds()
      await (what === "a setting" ? act(page) : button(page, "Save").click())
      await until(page, () => asked.taken.length, "it is sent again")
      await drawn(page)
      assert.equal(await error.count(), 0)
    } finally { await tab.close() }
  })
}

const DETECTION = "Extra automation detection", CLEANUP = "Automatic cleanup"
const flip = (name) => (page) => page.getByRole("switch", { name }).click()
const keep = (days) => (page) => page.getByRole("radio", { name: `${days} days` }).click()
/** How Settings shows three settings (runs in the page). */
const shown = () => ({
  hook_dom: document.querySelector('[role="switch"][aria-label="Extra automation detection"]').dataset.state === "checked",
  auto_free: document.querySelector('[role="switch"][aria-label="Automatic cleanup"]').dataset.state === "checked",
  retention_days: parseInt(document.querySelector('[aria-label="Session retention"] [data-state="on"]').textContent) || 0,
})

/** The settings page, whose server takes two changes, one after the other, `apart` between them, and answers neither:
 *  answers(which, how the settings were then; null: refused) does. */
async function twoChanges([first, second], apart = 0) {
  const tab = await open(app), { page } = tab, asked = await silentServer(page, "**/api/settings", { method: "POST" })
  asked.holds()
  await page.goto(app.url("#/settings"))
  await first(page)
  await until(page, () => asked.taken.length === 1, "it is sent")
  await page.clock.fastForward(apart)
  await second(page)
  await until(page, () => asked.taken.length === 2, "it is sent too")
  const answers = async (which, settings) => {
    const answered = page.waitForResponse((response) => response.request() === asked.taken[which].request(), SHOWN).then((response) => response.finished())
    asked.says(settings ? { json: { ...SETTINGS, ...settings } } : { status: 503, json: { error: "Not now." } })
    await asked.reply(asked.taken[which])
    await answered
    await drawn(page)
  }
  return { ...tab, answers }
}

test("settings changed one after the other: the page says that one takes long once that one does", async () => {
  const tab = await twoChanges([flip(DETECTION), flip(CLEANUP)], SLOW_MS * 0.9), { page } = tab
  try {
    await tab.answers(0, { hook_dom: true })
    await page.clock.fastForward(SLOW_MS * 0.2)
    await drawn(page)
    assert.equal(await page.getByText(SAYS.change).count(), 0, "the first is answered, and the second hasn't taken long yet")
    await page.clock.fastForward(SLOW_MS * 0.8)
    await page.getByText(SAYS.change).waitFor(SHOWN)
    await tab.answers(1, { hook_dom: true, auto_free: false })
    await page.getByText(SAYS.change).waitFor(GONE)
  } finally { await tab.close() }
})

test("settings changed one after the other, and neither answered: the page says so once the first one takes long", async () => {
  const { page, close } = await twoChanges([flip(DETECTION), flip(CLEANUP)], SLOW_MS * 0.5)
  try {
    await page.clock.fastForward(SLOW_MS * 0.5)
    await page.getByText(SAYS.change).waitFor({ timeout: SLOW_MS * 0.4 }) // the second one's 10 seconds aren't over by then
  } finally { await close() }
})

/** Two changes on their way together: the answers in the order they come, each saying how the settings were when it was
 *  given, and what the page shows in the end. */
const BOTH = { hook_dom: true, auto_free: false }
const LATE = [
  { what: "the first one's answer comes last", changes: [flip(DETECTION), flip(CLEANUP)], come: [[1, BOTH], [0, { hook_dom: true }]], ends: BOTH },
  { what: "the second one's comes last, given before the first was made", changes: [flip(DETECTION), flip(CLEANUP)], come: [[0, BOTH], [1, { auto_free: false }]], ends: BOTH },
  { what: "both of the same setting, the first one's answer comes last", changes: [keep(30), keep(90)], come: [[1, { retention_days: 90 }], [0, { retention_days: 30 }]], ends: { retention_days: 90 } },
  { what: "both of the same setting, the second one refused at last", changes: [keep(30), keep(90)], come: [[0, { retention_days: 30 }], [1, null]], ends: { retention_days: 30 } },
  { what: "both of the same setting, the second one refused first", changes: [keep(30), keep(90)], come: [[1, null], [0, { retention_days: 30 }]], ends: { retention_days: 30 } },
]
for (const { what, changes, come, ends } of LATE) {
  test(`two changes of the settings at once, ${what}: no older value is put back`, async () => {
    const tab = await twoChanges(changes), { page } = tab
    try {
      let before = await page.evaluate(shown)
      const expected = { ...before, ...ends }
      for (const [which, settings] of come) {
        await tab.answers(which, settings)
        const now = await page.evaluate(shown)
        for (const key of Object.keys(ends)) assert.ok(now[key] === before[key] || now[key] === ends[key], `${key}: ${before[key]}, then ${now[key]}`)
        for (const key of Object.keys(ends)) assert.ok(before[key] !== ends[key] || now[key] === ends[key], `${key} is put back`)
        before = now
      }
      assert.deepEqual(before, expected)
    } finally { await tab.close() }
  })
}

for (const width of [390, 1280]) {
  test(`a setting far down the page, then Log out from there: what the page says of each is in view (${width} wide)`, async () => {
    const tab = await open(app, { answers: loggedIn, width }), { page } = tab
    try {
      const asked = await silentServer(page, "**/api/{settings,logout}", { method: "POST" })
      asked.holds()
      await page.goto(atWeb("#/settings"))
      const saysSo = async (what) => {
        await page.clock.fastForward(SLOW_MS)
        await page.getByText(SAYS.change).waitFor(SHOWN)
        assert.ok(await inView(page.getByText(SAYS.change)), what)
        assert.ok(!(await inView(heading("Settings", 1)(page))), "above the cards it wouldn't be")
      }
      await flip(CLEANUP)(page)
      await saysSo("that the setting takes long")
      await asked.answers()
      await page.getByText(SAYS.change).waitFor(GONE)
      asked.holds()
      await button(page, "Log out").click()
      await saysSo("that Log out takes long")
    } finally { await tab.close() }
  })
}
