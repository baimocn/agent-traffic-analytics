// A server that takes a page's request and doesn't answer (DESIGN.md §6.3), in Chromium against the built app. Whatever
// a page reads: once the limit has passed (src/lib/slow.ts SLOW_MS; not a moment before) it says that it takes longer
// than usual, with Try again, while the request stays on its way: an answer that comes then shows the page, with
// nothing asked for again; Try again cancels the request and asks again. With earlier data still on the page (another
// date range, a filter) a notice above it says so, until the new data is there. What asks without showing it: the top
// bar asks again with a page's Try again, gives up what it asked once the login ends, and knows no less than a page told
// it; a page that asks every few seconds keeps one request on its way, gives up one that stays unanswered (LOST_MS), and
// leaves none behind. An error doesn't stand for the next request. What the pages change: slow-changes.test.mjs; the
// replay: slow-replay.test.mjs; a page without its own files: not-drawn.test.mjs.
// Usage: node --test tests/
import assert from "node:assert/strict"
import { after, before, test } from "node:test"
import { DASHBOARD_NAME } from "../scripts/shots.mjs"
import { LOST_MS, SLOW_MS } from "../src/lib/slow.ts"
import { WORDS } from "../src/lib/words.ts"
import { sample, startApp } from "./app.mjs"
import { GONE, NOW, SAYS, SHOWN, button, css, drawn, heading, open, silentServer, staysQuiet, text, until } from "./silent-server.mjs"

const NAME = sample("../../../../agentcake/data/product").name
const SETTINGS = sample("settings"), SESSIONS = sample("sessions"), DETAIL = sample("session")
const CONNECTED = { ...sample("setup"), recorded: { sessions: 9, site: 9, agent: 4 } }
const connected = { "**/api/setup": CONNECTED }

let app
before(async () => { app = await startApp() })
after(() => app?.close())

async function pick(page, name, item) {
  await page.getByRole("combobox", { name }).first().click()
  await page.getByRole("option", { name: item, exact: true }).click()
}

/** What the pages read: the address, the request that gets no answer (how many of them: the top bar reads some too),
 *  what the page says it loads, and what shows once it has the answer. act: what asks for it, on a page already there. */
const READS = [
  { what: "the login", at: () => app.url("#/").replace("//127.0.0.1:", `//${DASHBOARD_NAME}:`), glob: "**/api/login", note: `Loading ${NAME}…`, shows: heading("Connect your website") },
  { what: "the registration", at: () => app.url("#/"), glob: "**/api/register", note: `Loading ${NAME}…`, shows: heading("Connect your website") },
  { what: "the setup steps", at: () => app.url("#/"), glob: "**/api/setup", requests: 2, note: "Loading the setup steps…", shows: heading("Connect your website") },
  { what: "the setup steps' settings", at: () => app.url("#/"), glob: "**/api/settings", requests: 2, note: "Loading your website's settings…", shows: heading("Connect your website") },
  { what: "whether anything is recorded", at: () => app.url("#/dashboard"), answers: connected, glob: "**/api/setup", requests: 2, note: "Loading the dashboard…", shows: heading(WORDS.deepDive) },
  { what: "the dashboard's overview", at: () => app.url("#/dashboard"), answers: connected, glob: "**/api/overview*", note: "Loading the dashboard…", shows: heading(WORDS.deepDive) },
  { what: "the dashboard's tables", at: () => app.url("#/dashboard"), answers: connected, glob: "**/api/web*", note: "Loading the dashboard…", shows: heading(WORDS.deepDive) },
  { what: "one likely intent's agents", at: () => app.url("#/dashboard"), answers: connected, glob: "**/api/web?*intent=*", ready: heading(WORDS.deepDive), act: (page) => pick(page, "Likely intent", "Shopping"), note: "Loading Top agents…", shows: css('[data-slot="card"]:has-text("Top agents") svg.avatar >> nth=0') },
  { what: "the path funnel", at: () => app.url("#/dashboard?step=%2Fpricing&step=%2Fsignup"), answers: connected, glob: "**/api/funnel*", note: `Loading ${WORDS.funnel.loading}…`, shows: text(WORDS.funnel.denominator) },
  { what: "the session list", at: () => app.url("#/sessions"), glob: "**/api/sessions*", note: "Loading sessions…", shows: css('a[href^="#/sessions/"] >> nth=0') },
  { what: "a session", at: () => app.url(`#/sessions/${DETAIL.session.id}`), glob: `**/api/session/${DETAIL.session.id}`, note: "Loading this session…", shows: heading(DETAIL.title, 1) },
  { what: "the settings", at: () => app.url("#/settings"), glob: "**/api/timezones", note: "Loading settings…", shows: text("Your website's domain") },
]

/** A page whose read gets no answer, its loading note on it. */
async function waiting({ at, answers, glob, requests = 1, ready, act, note }) {
  const tab = await open(app, { answers }), { page } = tab
  const asked = await silentServer(page, glob)
  if (!act) asked.holds()
  await page.goto(at())
  if (act) {
    await ready(page).waitFor(SHOWN)
    asked.holds()
    await act(page)
  }
  await page.getByText(note, { exact: true }).waitFor(SHOWN)
  await until(page, () => asked.taken.length === requests, `${requests} requests to ${glob}`)
  return { ...tab, asked, requests }
}

for (const read of READS) {
  test(`${read.what}, not answered: past the limit the page says so and goes on waiting, and a late answer shows it`, async () => {
    const tab = await waiting(read), { page, asked, requests } = tab
    try {
      assert.equal(await page.getByText(SAYS.loading).count(), 0)
      await page.clock.fastForward(SLOW_MS)
      await page.getByText(SAYS.loading).waitFor(SHOWN)
      assert.ok(await page.getByText(read.note, { exact: true }).isVisible(), "it still loads")
      assert.ok(await button(page, "Try again").isVisible())
      await page.clock.fastForward(LOST_MS)
      assert.deepEqual([asked.taken.length, asked.cancelled.length], [requests, 0], "its request stays on its way, for as long as it takes")
      assert.equal(await read.shows(page).count(), 0)
      await asked.answers()
      await read.shows(page).waitFor(SHOWN)
      await page.getByText(read.note, { exact: true }).waitFor(GONE)
      await staysQuiet(page, read.shows)
      assert.equal(asked.repeats(), 0)
    } finally { await tab.close() }
  })

  test(`${read.what}, not answered: Try again cancels the request, asks again, and the page shows`, async () => {
    const tab = await waiting(read), { page, asked, requests } = tab
    try {
      await page.clock.fastForward(SLOW_MS)
      await button(page, "Try again").click()
      await page.getByText(SAYS.loading).waitFor(GONE)
      await until(page, () => asked.taken.length === 2 * requests, "each request that got no answer is sent once more")
      await until(page, () => asked.cancelled.length === requests, "and the first ones are given up")
      asked.recovers()
      await page.clock.fastForward(SLOW_MS)
      await button(page, "Try again").click()
      await read.shows(page).waitFor(SHOWN)
      await staysQuiet(page, read.shows)
    } finally { await tab.close() }
  })
}

test("the notice comes at the limit, not before", async () => {
  const tab = await open(app), { page } = tab
  try {
    await page.clock.pauseAt(new Date(NOW.getTime() + LOST_MS))
    const asked = await silentServer(page, "**/api/register")
    asked.holds()
    await page.goto(app.url("#/"))
    await until(page, () => asked.taken.length, "the page asks")
    await page.clock.runFor(SLOW_MS - 1)
    assert.equal(await page.getByText(SAYS.loading).count(), 0)
    await page.clock.runFor(1)
    await page.getByText(SAYS.loading).waitFor(SHOWN)
  } finally { await tab.close() }
})

/** A change of what a page shows, with the earlier data on it until the answer comes, which shows something new. */
const CHANGES = [
  { what: "another date range", at: "#/dashboard", glob: "**/api/web?range=30d", ready: heading(WORDS.deepDive), act: (page) => pick(page, "Date range", "Last 30 days"),
    answer: { json: { ...sample("web"), time_zone: "UTC+12:45" } }, shows: text(WORDS.timesIn("UTC+12:45")) },
  { what: "a filter of the session list", at: "#/sessions", glob: "**/api/sessions?*verdict=bot*", ready: css('a[href^="#/sessions/"] >> nth=0'), act: (page) => page.getByRole("radio", { name: /^Script bot/ }).click(),
    answer: { json: { ...SESSIONS, results: [{ ...SESSIONS.results[0], id: "new-1" }] } }, shows: css('a[href^="#/sessions/new-1"]') },
]
for (const { what, at, glob, ready, act, answer, shows } of CHANGES) {
  test(`${what}, not answered: a notice above the earlier data says so, until the new data is there, late or after Try again`, async () => {
    for (const tryAgain of [false, true]) {
      const tab = await open(app, { answers: connected }), { page } = tab
      try {
        const asked = await silentServer(page, glob, { answer })
        await page.goto(app.url(at))
        await ready(page).waitFor(SHOWN)
        asked.holds()
        await act(page)
        await until(page, () => asked.taken.length, "the new data is asked for")
        assert.equal(await page.getByText(SAYS.earlier).count(), 0)
        await page.clock.fastForward(SLOW_MS)
        await page.getByText(SAYS.earlier).waitFor(SHOWN)
        assert.deepEqual([await ready(page).isVisible(), await shows(page).count(), asked.taken.length], [true, 0, 1], "the earlier data stays, and its request on its way")
        if (tryAgain) {
          asked.recovers()
          await button(page, "Try again").click()
        } else await asked.answers()
        await shows(page).waitFor(SHOWN)
        await staysQuiet(page, shows)
        await until(page, () => asked.cancelled.length === Number(tryAgain), "only Try again gives the request up")
        assert.equal(asked.repeats(), Number(tryAgain))
      } finally { await tab.close() }
    }
  })
}

test("Load more, not answered: the list says so under its rows, and Try again asks for the same rows again", async () => {
  const tab = await open(app), { page } = tab
  try {
    const asked = await silentServer(page, "**/api/sessions?*cursor=*", { answer: { json: { ...SESSIONS, results: [{ ...SESSIONS.results[0], id: "more-1" }], next: null } } })
    await page.route("**/api/sessions?range=*", (route) => (route.request().url().includes("cursor=") ? route.fallback() : route.fulfill({ json: { ...SESSIONS, next: "c1", total: SESSIONS.results.length + 1 } })))
    await page.goto(app.url("#/sessions"))
    const more = page.getByRole("button", { name: /^Load \d+ more sessions$/ })
    await more.waitFor(SHOWN)
    asked.holds()
    await more.click()
    await page.clock.fastForward(SLOW_MS)
    const notice = page.getByText(SAYS.loading), last = page.locator('a[href^="#/sessions/"]').last(), loaded = css('a[href^="#/sessions/more-1"]')
    await notice.waitFor(SHOWN)
    assert.ok((await last.boundingBox()).y < (await notice.boundingBox()).y)
    asked.recovers()
    await button(page, "Try again").click()
    await loaded(page).waitFor(SHOWN)
    await until(page, () => asked.cancelled.length === 1, "the first request is given up")
    assert.deepEqual([asked.sent.length, asked.repeats()], [2, 1])
    await staysQuiet(page, loaded)
  } finally { await tab.close() }
})

test("an error goes once something else is asked for: the page says that it loads, and past the limit that it takes long", async () => {
  const tab = await open(app, { answers: connected }), { page } = tab
  try {
    const failed = page.getByRole("heading", { name: "Unable to load the dashboard" })
    await page.route("**/api/web*", (route) => route.fulfill({ status: 503, json: { error: "AgentCake is busy." } }))
    await page.goto(app.url("#/dashboard"))
    await failed.waitFor(SHOWN)
    const asked = await silentServer(page, "**/api/web?range=30d")
    asked.holds()
    await pick(page, "Date range", "Last 30 days")
    await page.getByText("Loading the dashboard…", { exact: true }).waitFor(SHOWN)
    assert.equal(await failed.count(), 0)
    await page.clock.fastForward(SLOW_MS)
    await page.getByText(SAYS.loading).waitFor(SHOWN)
    await asked.answers()
    await failed.waitFor(SHOWN)
    await staysQuiet(page, () => failed)
  } finally { await tab.close() }
})

test("the top bar's website comes back with a page's Try again, when its own requests got no answer either", async () => {
  const tab = await open(app), { page } = tab
  try {
    const asked = await silentServer(page, "**/api/{settings,setup}")
    asked.holds()
    await page.goto(app.url("#/settings"))
    await page.getByText("Loading settings…", { exact: true }).waitFor(SHOWN)
    await until(page, () => asked.taken.length === 3, "the top bar's two, and the page's settings")
    await page.clock.fastForward(SLOW_MS)
    asked.recovers()
    await button(page, "Try again").click()
    await page.locator("header").getByText(SETTINGS.site_domain).waitFor(SHOWN)
    await until(page, () => asked.cancelled.length === asked.taken.length, "none is left on its way")
  } finally { await tab.close() }
})

test("the top bar keeps the website when a page's Try again asks for it anew and that fails", async () => {
  const tab = await open(app), { page } = tab
  try {
    const address = page.locator("header").getByText(SETTINGS.site_domain)
    await page.goto(app.url("#/settings"))
    await address.waitFor(SHOWN)
    await page.route("**/api/**", (route) => route.fulfill({ status: 503, json: { error: "Not now." } }))
    await page.getByRole("link", { name: "Session replay" }).first().click()
    await button(page, "Try again").waitFor(SHOWN)
    const refused = ["settings", "setup"].map((name) => page.waitForResponse(`**/api/${name}`, SHOWN).then((response) => response.finished()))
    await button(page, "Try again").click()
    await Promise.all(refused)
    await button(page, "Try again").waitFor(SHOWN)
    await staysQuiet(page, () => address)
  } finally { await tab.close() }
})

test("the top bar gives up what it asked for at Log out", async () => {
  const tab = await open(app, { answers: { "**/api/login": { logged_in: true, password_set: true } } }), { page } = tab
  try {
    const asked = await silentServer(page, "**/api/{settings,setup}")
    asked.holds()
    await page.route("**/api/logout", (route) => route.fulfill({ json: { logged_in: false } }))
    await page.goto(app.url("#/sessions").replace("//127.0.0.1:", `//${DASHBOARD_NAME}:`))
    await until(page, () => asked.taken.length === 2, "the top bar's two")
    await button(page, "Log out").click()
    await heading(`Log in to ${NAME}`, 1)(page).waitFor(SHOWN)
    await until(page, () => asked.cancelled.length === 2, "neither is left on its way")
  } finally { await tab.close() }
})

/** What a page tells the top bar, and what the bar's own first request would say: how the settings are, which request, what
 *  the page does, and the link that shows in the bar from then on. */
const TOLD = [
  { what: "the address saved since", settings: SETTINGS, older: "**/api/settings", link: { name: "new.example" }, href: "https://new.example/",
    act: async (page) => {
      await button(page, "Install manually").click()
      await page.getByLabel("Website domain").fill("new.example")
      await button(page, "Save").click()
    } },
  { what: "the first visit since", settings: { ...SETTINGS, site_domain: "" }, older: "**/api/setup", link: { name: "Set up your website" }, href: "#/settings",
    act: (page) => page.route("**/api/sessions*", (route) => route.fulfill({ json: { ...SESSIONS, results: [{ ...SESSIONS.results[0], demo_shop: false }] } })) },
]
for (const { what, settings, older, link, href, act } of TOLD) {
  test(`an older answer to the top bar leaves what a page told it: ${what}`, async () => {
    const tab = await open(app, { answers: { "**/api/sessions*": { ...SESSIONS, results: [] } } }), { page } = tab
    try {
      await page.route("**/api/settings", (route) => route.fulfill({ json: { ...settings, ...(route.request().method() === "POST" && { site_domain: "new.example" }) } }))
      const bars = await new Promise((held) => { // the bar asks before the setup steps do
        page.route(older, (route) => route.fallback())
        page.route(older, (route) => { held({ route, over: new Promise((done) => ["requestfinished", "requestfailed"].forEach((how) => page.on(how, (request) => request === route.request() && done()))) }) }, { times: 1 })
          .then(() => page.goto(app.url("#/")))
      })
      const shown = page.locator("header").getByRole("link", { ...link, exact: true }).and(page.locator(`[href="${href}"]`))
      await act(page)
      await shown.waitFor(SHOWN)
      await bars.route.fallback().catch(() => undefined) // the page gave it up
      await bars.over
      await drawn(page)
      assert.ok(await shown.isVisible())
    } finally { await tab.close() }
  })
}

/** The pages that ask every few seconds (refresh_ms): what they ask, and what shows once that is answered anew. */
const POLLS = [
  { what: "the settings page", at: "#/settings", glob: "**/api/settings", ready: text("Your website's domain"), answer: { json: { ...SETTINGS, last_seen: { ...SETTINGS.last_seen, site: "just now" } } }, shows: text("Last received: just now") },
  { what: "the setup steps", at: "#/", glob: "**/api/sessions*", before: { json: { ...SESSIONS, results: [] } }, ready: text("No visits yet"), answer: { json: { ...SESSIONS, results: [{ ...SESSIONS.results[0], demo_shop: false }] } }, shows: text("First visit received") },
]
for (const { what, at, glob, before: earlier, ready, answer, shows } of POLLS) {
  test(`${what}, whose server stops answering, keeps one request on its way, then asks again, shows what it says, and leaves none behind`, async () => {
    const tab = await open(app), { page } = tab, every = SETTINGS.refresh_ms
    try {
      const asked = await silentServer(page, glob, { answer: earlier })
      await page.goto(app.url(at))
      await ready(page).waitFor(SHOWN)
      await page.clock.pauseAt(new Date(NOW.getTime() + 10 * LOST_MS))
      asked.holds()
      let asks = false
      for (let polls = 0; !asks && polls < 5; polls++) { // the last one before may still be on its way
        await page.clock.runFor(every)
        asks = await until(page, () => asked.taken.length, "it asks", 1000).then(() => true, () => false)
      }
      await page.clock.runFor(LOST_MS - 2 * every)
      assert.deepEqual([asked.taken.length, asked.cancelled.length], [1, 0], "one request, however often the page would ask")
      await page.clock.runFor(3 * every)
      await until(page, () => asked.taken.length === 2 && asked.cancelled.length === 1, "the first one is given up, and it asks anew")
      assert.equal(await shows(page).count(), 0)
      asked.says(answer)
      await asked.reply(asked.taken.at(-1))
      await shows(page).waitFor(SHOWN)
    } finally { await tab.close() }
  })

  test(`${what}, left while its server doesn't answer, leaves no request behind`, async () => {
    const tab = await open(app), { page } = tab
    try {
      const asked = await silentServer(page, glob, { answer: earlier })
      await page.goto(app.url(at))
      await ready(page).waitFor(SHOWN)
      asked.holds()
      await page.clock.runFor(SETTINGS.refresh_ms)
      await until(page, () => asked.taken.length === 1, "it asks")
      asked.recovers()
      await page.getByRole("link", { name: "Session replay" }).first().click()
      await heading(WORDS.sessionsPage, 1)(page).waitFor(SHOWN)
      await until(page, () => asked.cancelled.length === 1, "given up")
    } finally { await tab.close() }
  })
}
