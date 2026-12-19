// The session list (Session replay) in Chromium, against the built app and the sample list: the verdict chips are All
// (picked by default), Agent, Human and Bot, each verdict in its badge's colours by one rule; Agent rows stand out and
// bot rows are muted, under Agent the split (Agent only, Human + agent) combines with the agent's name (a link to one
// name shows that agent), the count names one session in the singular, and the agent and date filters reach the API
// (an old link's Today opens the default range, Last 7 days). The likely intent filter lists each intent with how many
// sessions have it under the other filters, and narrows the list. After an upgrade from a version before 0.6.2, the
// dashboard's note on joining its tabs into sessions shows above the filters too, and none once they are.
// Usage: node --test tests/
import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { after, before, test } from "node:test"
import { integer } from "../src/lib/format.ts"
import { WORDS } from "../src/lib/words.ts"
import { ROW_WIDTHS, TABLET, VISIT_UPGRADE, avatarLooks, openTab, outOfPlace, sample, startApp, unsureGrey, wrapped } from "./app.mjs"

const judging = JSON.parse(readFileSync(new URL("../../agentcake/data/judging.en.json", import.meta.url), "utf8"))
/** The likely intents' names, in the order the API tries them (agentcake/data/intent.json). */
const INTENTS = JSON.parse(readFileSync(new URL("../../agentcake/data/intent.json", import.meta.url), "utf8")).names

const WAIT_MS = 15000
let app
before(async () => { app = await startApp() })
after(() => app?.close())

const list = sample("sessions")
const ids = (page) => page.$$eval('a[href^="#/sessions/"]', (rows) => rows.map((row) => row.getAttribute("href").split("?", 1)[0].split("/").pop()))
const rowById = (page, id) => page.locator(`a[href="#/sessions/${id}"], a[href^="#/sessions/${id}?"]`)
const sessionsAsked = (requests) => requests.map((u) => new URL(u)).filter((u) => u.pathname === "/api/sessions").map((u) => Object.fromEntries(u.searchParams))

/** The likely intent menu's options as they read, once it is open. */
async function intentOptions(page) {
  await page.getByRole("listbox").waitFor({ timeout: WAIT_MS })
  return (await page.getByRole("option").allInnerTexts()).map((t) => t.replace(/\s+/g, " ").trim())
}

async function open(query = "", style) {
  const tab = await openTab(app, { style })
  await tab.page.goto(app.url(`#/sessions${query}`))
  await tab.page.waitForSelector('[aria-label="Session type"]', { timeout: WAIT_MS })
  return tab
}

test("the page is Session replay, and the chips are All, picked by default, then Agent, Human and Bot, each with its count", async () => {
  const tab = await open()
  try {
    await tab.page.getByRole("heading", { name: WORDS.sessionsPage, level: 1 }).waitFor({ timeout: WAIT_MS })
    const chips = tab.page.locator('[aria-label="Session type"] > *')
    const { verdicts } = judging
    assert.deepEqual((await chips.allInnerTexts()).map((t) => t.replace(/\s+/g, " ")), [`All ${list.counts.all}`, `${verdicts.agent.label} ${list.counts.agent}`,
      `${verdicts.human.label} ${list.counts.human}`, `${verdicts.bot.label} ${list.counts.bot}`])
    assert.deepEqual(await chips.evaluateAll((els) => els.map((el) => el.dataset.state)), ["on", "off", "off", "off"])
    assert.equal(await tab.page.getByRole("link", { name: WORDS.sessionsPage }).count(), 1, "the top bar names the page the same way")
  } finally { await tab.close() }
})

test("the chips and the count above the list write a thousand or more with a comma between thousands", async () => {
  const counts = { all: 12345, human: 7000, agent: 4321, bot: 1024, agent_only: 4000, human_agent: 321, thin: 1500 }
  const tab = await openTab(app)
  try {
    await tab.page.route("**/api/sessions**", (route) => route.fulfill({ json: { ...list, counts, total: counts.all } }))
    await tab.page.goto(app.url("#/sessions"))
    await tab.page.waitForSelector('[aria-label="Session type"]', { timeout: WAIT_MS })
    const { verdicts } = judging
    assert.deepEqual((await tab.page.locator('[aria-label="Session type"] > *').allInnerTexts()).map((t) => t.replace(/\s+/g, " ")),
      ["All 12,345", `${verdicts.agent.label} 4,321`, `${verdicts.human.label} 7,000`, `${verdicts.bot.label} 1,024`])
    assert.ok((await tab.page.locator("main").innerText()).includes("12,345 sessions, sorted from newest to oldest"))
  } finally { await tab.close() }
})

test("the title has no description under it: the Bot chip and the rows themselves say what the list holds", async () => {
  const tab = await open()
  try {
    const header = tab.page.getByRole("heading", { name: WORDS.sessionsPage, level: 1 }).locator("xpath=..")
    assert.equal(await header.locator("p").count(), 0)
  } finally { await tab.close() }
})

test("in Cake, each verdict chip has its badge's colours, by one rule picked or not; All is neutral", async () => {
  const tab = await open("", "cake")
  try {
    const looks = async () => {
      // found and read in one evaluation: the list mounts again when the picked filter's sessions arrive, and a chip
      // found in one step (evaluateAll) can be gone, its computed colours empty, by the next
      const chips = await tab.page.evaluate(() => [...document.querySelectorAll('[aria-label="Session type"] > *')].map((el) => {
        const style = getComputedStyle(el)
        return { variant: el.dataset.variant, background: style.backgroundColor, color: style.color }
      }))
      // the badge's colours straight from its tokens (a Bot's are unsure's), never through utility classes: the CSS
      // that ships has only the classes the pages use
      const badges = await tab.page.evaluate(() => Object.fromEntries(["human", "agent", "bot"].map((v) => {
        const token = v === "bot" ? "unsure" : v
        const probe = document.createElement("span")
        probe.style.backgroundColor = `var(--${token}-soft)`
        probe.style.color = `var(--${token}-foreground)`
        document.body.append(probe)
        const style = getComputedStyle(probe), out = { background: style.backgroundColor, color: style.color, strong: "" }
        probe.style.backgroundColor = `var(--${token}-foreground)`
        out.strong = getComputedStyle(probe).backgroundColor
        probe.remove()
        return [v, out]
      })))
      return { chips, badges }
    }
    let { chips, badges } = await looks()
    assert.deepEqual(chips.map((c) => c.variant), ["outline", "agent", "human", "bot"])
    for (const chip of chips.slice(1)) assert.deepEqual([chip.background, chip.color], [badges[chip.variant].background, badges[chip.variant].color], chip.variant)
    for (const [index, verdict] of [[1, "agent"], [2, "human"], [3, "bot"]]) {
      await tab.page.locator('[aria-label="Session type"] > *').nth(index).click()
      await tab.page.waitForURL(new RegExp(`filter=${verdict}`))
      // the chip eases into its picked colours: wait for them to settle rather than read them mid-way
      await tab.page.waitForFunction(([i, want]) => getComputedStyle(document.querySelectorAll('[aria-label="Session type"] > *')[i]).backgroundColor === want,
        [index, badges[verdict].strong], { timeout: WAIT_MS })
      ;({ chips } = await looks())
      assert.equal(chips[index].background, badges[verdict].strong, `${verdict} picked: its text colour as the background`)
    }
  } finally { await tab.close() }
})

test("in Cake, the filter bar is one height: its dropdowns are pills as tall as the verdict chips, and the small chips under them are pills", async () => {
  const tab = await open("?filter=agent", "cake")
  try {
    const shapes = (selector) => tab.page.locator(selector).evaluateAll((els) => els.map((el) => {
      const box = el.getBoundingClientRect()
      return { height: Math.round(box.height), pill: parseFloat(getComputedStyle(el).borderTopLeftRadius) >= box.height / 2 }
    }))
    assert.deepEqual(await shapes('[data-slot="select-trigger"]'), Array(3).fill({ height: 32, pill: true }), "the agent, likely intent and date dropdowns")
    assert.deepEqual(await shapes('[aria-label="Session type"] > *'), Array(4).fill({ height: 32, pill: true }), "All, Agent, Human and Bot")
    assert.ok((await shapes('[aria-label="Human involvement"] > *')).every((chip) => chip.pill), "the small chips are pills too")
  } finally { await tab.close() }
})

test("one session is counted in the singular", async () => {
  const tab = await openTab(app)
  try {
    await tab.page.route("**/api/sessions**", (route) => route.fulfill({ json: { ...list, results: list.results.slice(0, 1), total: 1, next: null } }))
    await tab.page.goto(app.url("#/sessions"))
    await tab.page.getByText("1 session, sorted from newest to oldest", { exact: true }).waitFor({ timeout: WAIT_MS })
  } finally { await tab.close() }
})

test("Agent keeps the Agent rows, every one highlighted", async () => {
  const tab = await open()
  try {
    const chips = tab.page.locator('[aria-label="Session type"] > *')
    await chips.nth(1).click()
    await tab.page.waitForURL(/filter=agent/)
    await tab.page.waitForFunction((n) => document.querySelectorAll('a[href^="#/sessions/"]').length === n, list.results.filter((s) => s.verdict === "agent").length)
    const rows = await tab.page.$$eval('a[href^="#/sessions/"]', (els) => els.map((el) => el.dataset.highlight))
    assert.ok(rows.every((h) => h === "true"), "every Agent row is highlighted")
  } finally { await tab.close() }
})

test("each Agent row's Crumb is named for screen readers and says what it marks in the tooltip on hover, never in an SVG title", async () => {
  const tab = await open("?filter=agent")
  try {
    const agents = list.results.filter((s) => s.verdict === "agent").length
    await tab.page.waitForFunction((n) => document.querySelectorAll('a[href^="#/sessions/"]').length === n, agents)
    const marks = await tab.page.$$eval("a[data-highlight] svg.crumb:not(.avatar)", (els) => els.map((el) => ({
      title: el.querySelector(":scope > title")?.textContent ?? null, ariaLabel: el.getAttribute("aria-label"),
    })))
    assert.deepEqual(marks, Array(agents).fill({ title: null, ariaLabel: WORDS.rowMarker }), "an SVG <title> would open the browser's own box")
    assert.equal(await tab.page.getByRole("img", { name: WORDS.rowMarker }).count(), agents, "screen readers read it as its name")
    await tab.page.locator("a[data-highlight] svg.crumb:not(.avatar)").first().hover()
    await tab.page.locator('[data-slot="tooltip-content"]').filter({ hasText: WORDS.rowMarker }).waitFor({ timeout: WAIT_MS })
  } finally { await tab.close() }
})

test("under Agent, the split and the agent's name combine and reach /api/sessions; no kind of agent", async () => {
  const tab = await open("?filter=agent")
  try {
    assert.equal(await tab.page.locator('[aria-label="Kind of agent"]').count(), 0)
    const asked = tab.page.waitForRequest((r) => {
      const u = new URL(r.url())
      return u.pathname === "/api/sessions" && u.searchParams.get("turns") === "human_agent" && u.searchParams.get("agent") === "Claude in Chrome"
    }, { timeout: WAIT_MS })
    await tab.page.locator('[aria-label="Human involvement"]').getByText(judging.turns.human_agent.label).click()
    await tab.page.waitForURL(/turns=human_agent/)
    await tab.page.getByRole("combobox", { name: "Agent" }).click()
    await tab.page.getByRole("option", { name: "Claude in Chrome" }).click()
    await asked
    const want = list.results.filter((s) => s.agent_turns === "human_agent" && s.agent === "Claude in Chrome").map((s) => s.id)
    await tab.page.waitForFunction((n) => document.querySelectorAll('a[href^="#/sessions/"]').length === n, want.length)
    assert.deepEqual(await ids(tab.page), want)
  } finally { await tab.close() }
})

test("under Human, the thin evidence filter keeps the sessions cake couldn't tell, each marked", async () => {
  const tab = await open("?filter=human")
  try {
    const asked = tab.page.waitForRequest((r) => {
      const u = new URL(r.url())
      return u.pathname === "/api/sessions" && u.searchParams.get("verdict") === "human" && u.searchParams.get("evidence") === "thin"
    }, { timeout: WAIT_MS })
    await tab.page.locator('[aria-label="Evidence"]').getByText(judging.evidence.thin.label).click()
    await tab.page.waitForURL(/evidence=thin/)
    await asked
    const want = list.results.filter((s) => s.verdict === "human" && s.evidence === "thin").map((s) => s.id)
    await tab.page.waitForFunction((n) => document.querySelectorAll('a[href^="#/sessions/"]').length === n, want.length)
    assert.deepEqual(await ids(tab.page), want)
    for (const row of await tab.page.$$('a[href^="#/sessions/"]')) assert.match(await row.innerText(), new RegExp(judging.evidence.thin.label))
  } finally { await tab.close() }
})

test("bot rows are muted and say there is no human behind them", async () => {
  const tab = await open("?filter=bot")
  try {
    const bots = list.results.filter((s) => s.verdict === "bot").map((s) => s.id)
    await tab.page.waitForFunction((n) => document.querySelectorAll('a[href^="#/sessions/"]').length === n, bots.length)
    assert.deepEqual(await ids(tab.page), bots)
    for (const row of await tab.page.$$('a[href^="#/sessions/"]')) {
      assert.match(await row.innerText(), /Script bot sessions are counted but don't show a timeline\./)
      assert.equal(await row.getAttribute("data-highlight"), null)
    }
  } finally { await tab.close() }
})

test("a link to one agent's name shows that agent's sessions, with the Agent filter on", async () => {
  const tab = await open(`?filter=agent&agent=${encodeURIComponent("Muse")}`)
  try {
    assert.equal(await tab.page.locator('[aria-label="Session type"] > *').nth(1).getAttribute("data-state"), "on")
    await tab.page.waitForFunction(() => document.querySelectorAll('a[href^="#/sessions/"]').length === 1)
    assert.deepEqual(await ids(tab.page), list.results.filter((s) => s.agent === "Muse").map((s) => s.id))
  } finally { await tab.close() }
})

test("an unnamed agent's row says what its evidence shows in its tag, with the one grey avatar; a named one gives how sure its name is inside its name's tag", async () => {
  const tab = await open("?filter=agent")
  try {
    const unnamed = list.results.find((s) => s.verdict === "agent" && !s.agent)
    const named = list.results.find((s) => s.verdict === "agent" && s.agent && s.certainty)
    const row = rowById(tab.page, unnamed.id)
    await row.waitFor({ timeout: WAIT_MS })
    assert.ok(unnamed.agent_label.startsWith(judging.names.unnamed.label + judging.names.separator), unnamed.agent_label)
    const tag = row.locator("[data-slot=badge]").filter({ hasText: new RegExp(`^${unnamed.agent_label}$`) })
    const avatars = await avatarLooks(tag)
    assert.equal(avatars.length, 1, "Unnamed's tag holds its avatar, as a named agent's does")
    assert.equal(avatars[0].fill, await unsureGrey(tab.page), "the grey Bot and Unknown use")
    assert.equal(await row.locator("svg.avatar").count(), 1)
    assert.match(await rowById(tab.page, named.id).locator("[data-slot=badge]").filter({ hasText: named.agent }).innerText(),
      new RegExp(`${named.agent}\\s*·\\s*${judging.names[named.certainty].label.toLowerCase()}`))
  } finally { await tab.close() }
})

test("the agent and date filters reach /api/sessions and narrow the rows; there is no source filter", async () => {
  const muse = list.results.find((s) => s.agent === "Muse").agent_label // the filter picks a label, as the dashboard counts it
  const tab = await open()
  try {
    await tab.page.getByRole("combobox", { name: "Agent" }).click()
    await tab.page.getByRole("option", { name: muse, exact: true }).click()
    await tab.page.waitForFunction(() => document.querySelectorAll('a[href^="#/sessions/"]').length === 1)
    assert.deepEqual(await ids(tab.page), list.results.filter((s) => s.agent === "Muse").map((s) => s.id))
    // The list already has one row, so wait for the request itself: on a busy machine it can come after the URL changes.
    const askedLastDay = tab.page.waitForRequest((r) => {
      const u = new URL(r.url())
      return u.pathname === "/api/sessions" && u.searchParams.get("agent") === muse && u.searchParams.get("range") === "24h"
    }, { timeout: WAIT_MS })
    await tab.page.getByRole("combobox", { name: "Date range" }).click()
    assert.deepEqual(await tab.page.getByRole("option").allInnerTexts(), ["Last 24 hours", "Last 7 days", "Last 30 days", "All time"])
    await tab.page.getByRole("option", { name: "Last 24 hours" }).click()
    await tab.page.waitForURL(/range=24h/)
    await askedLastDay
    await tab.page.waitForFunction(() => document.querySelectorAll('a[href^="#/sessions/"]').length === 1)
    assert.ok(sessionsAsked(tab.requests).some((q) => q.agent === muse && q.range === "24h"))
    assert.equal(await tab.page.getByRole("combobox", { name: "Source" }).count(), 0)
  } finally { await tab.close() }
})

test("the likely intent filter lists All intents first, then each intent with how many sessions have it; one picked narrows the list", async () => {
  const tab = await open()
  try {
    const filter = tab.page.getByRole("combobox", { name: WORDS.intent.name, exact: true })
    assert.equal((await filter.innerText()).trim(), WORDS.intent.all)
    const counted = [WORDS.intent.all, ...Object.entries(INTENTS).map(([key, name]) => `${name} ${integer(list.intent_counts[key])}`)]
    await filter.click()
    assert.deepEqual(await intentOptions(tab.page), counted)
    const asked = tab.page.waitForRequest((r) => {
      const u = new URL(r.url())
      return u.pathname === "/api/sessions" && u.searchParams.get("intent") === "shopping"
    }, { timeout: WAIT_MS })
    await tab.page.getByRole("option", { name: new RegExp(`^${INTENTS.shopping} `) }).click()
    await tab.page.waitForURL(/intent=shopping/)
    await asked
    const want = list.results.filter((s) => s.intent?.key === "shopping").map((s) => s.id)
    assert.ok(want.length > 0 && want.length < list.results.length, "the sample shows the filter at work")
    await tab.page.waitForFunction((n) => document.querySelectorAll('a[href^="#/sessions/"]').length === n, want.length)
    assert.deepEqual(await ids(tab.page), want)
    assert.equal((await filter.innerText()).replace(/\s+/g, " ").trim(), `${INTENTS.shopping} ${integer(list.intent_counts.shopping)}`)
    // each intent is counted under every filter but intent: picking one changes no count
    await filter.click()
    assert.deepEqual(await intentOptions(tab.page), counted)
    await tab.page.keyboard.press("Escape")
  } finally { await tab.close() }
})

test("the intent filter combines with the verdict, reads its intent from the address and goes with Clear filters", async () => {
  const tab = await open("?filter=agent&intent=comparing")
  try {
    const agents = list.results.filter((s) => s.verdict === "agent")
    const want = agents.filter((s) => s.intent?.key === "comparing").map((s) => s.id)
    assert.ok(want.length > 0 && want.length < agents.length, "the sample shows both filters at work")
    await tab.page.waitForFunction((n) => document.querySelectorAll('a[href^="#/sessions/"]').length === n, want.length)
    assert.deepEqual(await ids(tab.page), want)
    assert.ok(sessionsAsked(tab.requests).some((q) => q.verdict === "agent" && q.intent === "comparing"))
    // each intent is counted under the verdict picked (the sample server counts the sample's Agent rows)
    await tab.page.getByRole("combobox", { name: WORDS.intent.name, exact: true }).click()
    assert.deepEqual((await intentOptions(tab.page)).slice(1),
      Object.entries(INTENTS).map(([key, name]) => `${name} ${integer(agents.filter((s) => s.intent?.key === key).length)}`))
    await tab.page.keyboard.press("Escape")
    await tab.page.route("**/api/sessions**", (route) => route.fulfill({ json: { ...list, results: [], total: 0, next: null } }))
    await tab.page.goto(app.url("#/sessions?intent=login&agent=Muse"))
    // no session has both: the hint names the intent, the date range and the agent filter
    await tab.page.getByText(WORDS.intent.noMatches, { exact: true }).waitFor({ timeout: WAIT_MS })
    assert.match(WORDS.intent.noMatches, /likely intent.*date range.*agent filter/)
    await tab.page.getByRole("button", { name: "Clear filters" }).click()
    await tab.page.waitForURL((url) => !url.hash.includes("intent="))
    // the page draws the cleared filters just after the address changes (react-router renders in a transition)
    await tab.page.getByRole("combobox", { name: WORDS.intent.name, exact: true }).filter({ hasText: new RegExp(`^${WORDS.intent.all}$`) })
      .waitFor({ timeout: WAIT_MS })
  } finally { await tab.close() }
})

test("an intent the list doesn't know opens the list unfiltered", async () => {
  const tab = await open("?intent=buying")
  try {
    assert.equal((await tab.page.getByRole("combobox", { name: WORDS.intent.name, exact: true }).innerText()).trim(), WORDS.intent.all)
    const asked = sessionsAsked(tab.requests)
    assert.ok(asked.length > 0 && asked.every((q) => !("intent" in q)))
  } finally { await tab.close() }
})

test("an old link to Today opens the session list on the default range, Last 7 days", async () => {
  const tab = await open("?range=today")
  try {
    assert.equal((await tab.page.getByRole("combobox", { name: "Date range" }).innerText()).trim(), "Last 7 days")
    const asked = sessionsAsked(tab.requests)
    assert.ok(asked.length > 0 && asked.every((q) => q.range === "7d"), JSON.stringify(asked))
  } finally { await tab.close() }
})

test("a table row's empty key (a referring domain without a referrer) reaches /api/sessions as key=, not as no key", async () => {
  const tab = await open(`?${new URLSearchParams({ dimension: "referring_domain", key: "", label: WORDS.web.direct })}`)
  try {
    await tab.page.getByText(`${WORDS.web.dimensions.referring_domain}: ${WORDS.web.direct}`).waitFor({ timeout: WAIT_MS })
    assert.ok(sessionsAsked(tab.requests).some((q) => q.dimension === "referring_domain" && q.key === ""))
  } finally { await tab.close() }
})

test("every session's row keeps its agents' tags whole, inside it and off its timeline and date, from a small phone to a desktop, and each on one line from a tablet on, in both styles", async () => {
  assert.ok(list.results.some((s) => s.agents?.length > 1), "the sample has a session two agents acted in")
  for (const style of ["cake", "minimal"]) {
    const tab = await open("", style)
    try {
      await tab.page.locator('a[href*="#/sessions/"]').first().waitFor({ timeout: WAIT_MS })
      for (const width of ROW_WIDTHS) {
        await tab.page.setViewportSize({ width, height: 900 })
        assert.deepEqual(await outOfPlace(tab.page), [], `${style}, ${width}px`)
        if (width >= TABLET) assert.deepEqual(await wrapped(tab.page), [], `${style}, ${width}px: one line each`)
      }
    } finally { await tab.close() }
  }
})

test("on a phone the filter tags wrap inside the bar at the small radius in both styles; a path filter says Script bots aren't counted", async () => {
  const path = "/product/rustic-embrace-orchid-stems/reviews/with-a-much-longer-tail-than-any-real-page"
  const query = "?" + new URLSearchParams({ path, dimension: "referring_domain", key: "x", label: "news.ycombinator.com/item?id=4242424242&context=agents-on-the-web" })
  for (const style of ["cake", "minimal"]) {
    const tab = await openTab(app, { width: 390, style })
    try {
      await tab.page.goto(app.url(`#/sessions${query}`))
      const tag = tab.page.getByText(WORDS.web.visitedPath(path), { exact: true })
      await tag.waitFor({ timeout: WAIT_MS })
      const bar = await tab.page.locator('[data-slot="card"]').first().boundingBox()
      for (const badge of [tag, tab.page.locator('[data-slot="badge"]').filter({ hasText: "Referring domain: " })]) {
        const [box, radius] = [await badge.boundingBox(), await badge.evaluate((el) => parseFloat(getComputedStyle(el).borderTopLeftRadius))]
        assert.ok(box.x + box.width <= bar.x + bar.width && box.height > 30, `${style}: wraps inside the bar`)
        assert.ok(radius <= 12, `${style}: the small radius, not a pill that cuts letters off (${radius}px)`)
      }
      await tab.page.getByText(WORDS.web.pathBotsNote, { exact: true }).waitFor({ timeout: WAIT_MS })
      const [scroll, width] = await tab.page.evaluate(() => [document.documentElement.scrollWidth, document.documentElement.clientWidth])
      assert.ok(scroll <= width, `${style}: the page doesn't scroll sideways`)
    } finally { await tab.close() }
  }
  const tab = await open()
  try { assert.equal(await tab.page.getByText(WORDS.web.pathBotsNote).count(), 0, "no path filter, no note") } finally { await tab.close() }
})

test("after an upgrade from a version before 0.6.2, the note on joining its tabs into sessions shows above the filters, and none once every tab is joined", async () => {
  const { joiningTitle, joining } = WORDS.visitUpgrade
  const product = JSON.parse(readFileSync(new URL("../../agentcake/data/product.json", import.meta.url), "utf8")).name
  for (const upgrade of [VISIT_UPGRADE.joining, null]) {
    const tab = await openTab(app)
    try {
      await tab.page.route("**/api/sessions**", async (route) => {
        const response = await route.fetch()
        await route.fulfill({ response, json: { ...(await response.json()), visit_upgrade: upgrade } })
      })
      await tab.page.goto(app.url("#/sessions"))
      const filters = tab.page.locator('[aria-label="Session type"]')
      await filters.waitFor({ timeout: WAIT_MS })
      const note = tab.page.getByRole("alert").filter({ hasText: joiningTitle })
      if (!upgrade) { assert.equal(await note.count(), 0); continue }
      const done = upgrade.total_tabs - upgrade.pending_tabs
      assert.equal((await note.innerText()).replace(/\s+/g, " ").trim(), `${joiningTitle} ${joining(integer(done), integer(upgrade.total_tabs), product)}`)
      assert.ok((await note.boundingBox()).y < (await filters.boundingBox()).y, "above the filters")
    } finally { await tab.close() }
  }
})

test("a link to a product's form shows that form's sessions, and the agent filter names it by the dashboard's label", async () => {
  const muse = list.results.find((s) => s.agent === "Muse")
  assert.notEqual(muse.agent_label, muse.agent, "the sample's Muse is one of its forms")
  const tab = await open(`?filter=agent&agent=${encodeURIComponent(muse.agent_label)}`)
  try {
    await tab.page.waitForFunction(() => document.querySelectorAll('a[href^="#/sessions/"]').length === 1)
    assert.deepEqual(await ids(tab.page), [muse.id])
    assert.equal((await tab.page.getByRole("combobox", { name: "Agent" }).innerText()).trim(), muse.agent_label)
  } finally { await tab.close() }
})
