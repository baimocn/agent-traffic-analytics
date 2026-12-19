// The settings page in Chromium, against the built app with /api/settings answered here: every item shows what
// /api/settings and /api/register say; a change is posted at once with only its field, and a selector list the browser
// can't read isn't posted; Your shop posts the paths that changed in one save, and a refused save says why above the
// cards and keeps what was typed; where visits come from is asked again while the page is open, leaving the form as it
// is; lists past their age limit and a full budget warn; the monthly update of the lists is a switch, with its last run,
// and failed updates in a row warn and give the command; "Delete all data" asks first and then posts /api/delete for everything;
// freeing space deletes the oldest replays of every kind once less than the rest of the budget than /api/settings's share
// is left, as its description says.
// Usage: node --test tests/
import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { after, before, test } from "node:test"
import { WORDS } from "../src/lib/words.ts"
import { openTab, sample, startApp } from "./app.mjs"

const WAIT_MS = 15000
const NAME = JSON.parse(readFileSync(new URL("../../agentcake/data/product.json", import.meta.url), "utf8")).name
// What cake answers when it refuses an order page that isn't parts of a path (config.coerce's sentence for the setting)
const REFUSED = JSON.parse(readFileSync(new URL("../../agentcake/data/copy.en.json", import.meta.url), "utf8"))
  .invalid_setting.shop_order_paths
const settings = sample("settings"), registered = sample("register")

let app
before(async () => { app = await startApp() })
after(() => app?.close())

/** The settings page with /api/settings answered by `answer` (a POST merges its body in, as cake saves it) and every
 *  post noted; then() swaps the answer later on. `look`: openTab's width and style. */
async function open(answer = settings, look = {}) {
  const tab = await openTab(app, look)
  const posts = [], deletes = []
  let current = answer
  await tab.page.route("**/api/settings", (route) => {
    const request = route.request()
    if (request.method() === "POST") {
      const body = JSON.parse(request.postData())
      posts.push(body)
      current = { ...current, ...body }
    }
    return route.fulfill({ json: current })
  })
  await tab.page.route("**/api/delete", (route) => {
    deletes.push(JSON.parse(route.request().postData()))
    current = { ...current, database: { ...current.database, sessions: 0 } }
    return route.fulfill({ json: { sessions: [] } })
  })
  await tab.page.goto(app.url("#/settings"))
  await tab.page.getByRole("heading", { name: "Settings", level: 1 }).waitFor({ timeout: WAIT_MS })
  await tab.page.getByText("Your website's domain", { exact: true }).waitFor({ timeout: WAIT_MS })
  return { ...tab, posts, deletes, swap: (next) => { current = next } }
}

const text = (page) => page.locator("main").innerText()


test("the time zone: the first choice follows this computer, typing finds a zone, and picking one posts it alone", async () => {
  const tab = await open()
  try {
    const picker = tab.page.getByRole("button", { name: WORDS.timeZone })
    const here = WORDS.followMachine(settings.route === "server" ? "This server" : "This computer", settings.timezone_machine.name, settings.timezone_machine.short)
    assert.equal((await picker.innerText()).trim(), here)
    const search = tab.page.getByRole("combobox", { name: WORDS.searchTimeZones })
    await picker.click()
    assert.equal((await tab.page.getByRole("option").first().innerText()).trim(), here, "the first choice, picked")
    await search.fill("shang")
    assert.deepEqual(await tab.page.getByRole("option").allInnerTexts(), ["Asia / Shanghai (UTC+08:00)"])
    await tab.page.getByRole("option", { name: "Asia / Shanghai (UTC+08:00)" }).click()
    await picker.filter({ hasText: "Shanghai" }).waitFor({ timeout: WAIT_MS })
    await picker.click()
    await search.fill("los ang")
    await tab.page.keyboard.press("Enter")
    await picker.filter({ hasText: "Los Angeles" }).waitFor({ timeout: WAIT_MS })
    await picker.click()
    await tab.page.getByRole("option").first().click()
    await picker.filter({ hasText: here }).waitFor({ timeout: WAIT_MS })
    assert.deepEqual(tab.posts, [{ timezone: "Asia/Shanghai" }, { timezone: "America/Los_Angeles" }, { timezone: "" }])
    await picker.click()
    await search.fill("Mars")
    assert.equal(await tab.page.getByRole("option").count(), 0)
    assert.equal(await tab.page.getByText(WORDS.noTimeZoneMatches).count(), 1)
  } finally { await tab.close() }
})

test("every item shows what /api/settings and /api/register say", async () => {
  const tab = await open()
  try {
    const page = tab.page, shown = await text(page)
    assert.equal(await page.getByLabel("Your website's domain").inputValue(), settings.site_domain)
    assert.ok(shown.includes(settings.site_key))
    assert.ok((await page.locator("pre").allInnerTexts()).includes(settings.script_tag), "the line to add, with the key")
    for (const when of Object.values(settings.last_seen)) assert.ok(shown.includes(`Last received: ${when}`), when)
    assert.ok(shown.includes("On a server"))
    assert.ok(shown.includes(`Your server didn't receive ${settings.server_half.missing.join(", ")} on its latest page requests.`))
    assert.ok(shown.includes(`Last log import: ${settings.server_half.logs.last} (${settings.server_half.logs.format})`))
    assert.equal(await page.getByRole("radio", { name: "Keep everything" }).getAttribute("aria-checked"), "true")
    assert.equal(await page.getByRole("switch", { name: "Automatic cleanup" }).getAttribute("aria-checked"), "true")
    assert.equal(await page.getByRole("switch", { name: "Extra automation detection" }).getAttribute("aria-checked"), "false")
    assert.equal(await page.getByRole("switch", { name: WORDS.autoUpdate.title }).getAttribute("aria-checked"), "true")
    assert.ok(shown.includes(WORDS.autoUpdate.on(settings.lists.city_database)))
    assert.ok(shown.includes(WORDS.autoUpdate.lastOk(settings.lists.last_update.when)))
    assert.equal(await page.getByLabel("Mask elements").inputValue(), settings.hide_selectors)
    assert.equal(await page.getByRole("switch", { name: /Name|Verification|Environment|Behavior/ }).count(), 0, "the four layers: shown, not switches")
    assert.ok(shown.includes(`Built on ${settings.lists.built}`) && shown.includes("Up to date"))
    assert.ok(shown.includes(`${NAME} doesn't collect usage data or telemetry.`))
    assert.equal(await page.getByLabel("Information sent to Tartini AI").locator("pre").innerText(), registered.sent.body)
    assert.ok(shown.includes(`email ${registered.delete_contact}`))
    assert.ok(!/Mask all page text|installed extensions|Export/.test(shown), "no switch or button without a feature behind it")
  } finally { await tab.close() }
})

/** {layer: the tag beside it} in How detection works ("1 · Name" is Name). */
async function layerTags(page) {
  const card = page.locator('[data-slot="card"]').filter({ has: page.getByText("How detection works", { exact: true }) })
  const rows = await card.locator("h4").evaluateAll((titles) => titles.map((h) => [h.textContent.trim(), h.closest(".grid").lastElementChild.textContent.trim()]))
  return Object.fromEntries(rows.flatMap(([title, tag]) => { const m = /^\d · (.+)$/.exec(title); return m ? [[m[1], tag]] : [] }))
}

test("on the local page, which has no login, Settings has no Your account and asks nothing about a login", async () => {
  const tab = await open()
  try {
    assert.equal(await tab.page.locator("[data-slot=card-title]", { hasText: "Your account" }).count(), 0)
    assert.equal(await tab.page.getByLabel("Current password").count(), 0)
    assert.deepEqual(tab.requests.filter((url) => new URL(url).pathname.endsWith("/api/login")), [])
  } finally { await tab.close() }
})

test("each layer says where it works, the same on this computer and on a server: Verification on a server only", async () => {
  const want = { Name: WORDS.layerLocalOrServer, Verification: WORDS.layerServerOnly, Environment: WORDS.layerLocalOrServer, Behavior: WORDS.layerLocalOrServer }
  for (const route of ["this_computer", "server"]) {
    const tab = await open({ ...settings, route })
    try {
      assert.deepEqual(await layerTags(tab.page), want, route)
      assert.ok(!/Runs locally/.test(await text(tab.page)), route)
    } finally { await tab.close() }
  }
})

test("the cards come in three rows of two, each row's cards starting and ending together", async () => {
  const tab = await open()
  try {
    const rows = await tab.page.locator("main div.grid.items-stretch").evaluateAll((grids) => grids.map((grid) => {
      const row = grid.getBoundingClientRect()
      return [...grid.children].map((child) => {
        const last = child.matches('[data-slot="card"]') ? child : child.querySelector(':scope > [data-slot="card"]:last-child')
        return { top: Math.round(child.getBoundingClientRect().top - row.top), bottom: Math.round(row.bottom - last.getBoundingClientRect().bottom) }
      })
    }))
    assert.equal(rows.length, 3)
    for (const row of rows) assert.deepEqual(row, [{ top: 0, bottom: 0 }, { top: 0, bottom: 0 }], JSON.stringify(rows))
  } finally { await tab.close() }
})

test("on a 320 px phone every card stays on the page and its words inside it, a long data folder's path too", async () => {
  const long = { ...settings, database: { ...settings.database, path: "/srv/agentcake_data_of_the_flowers_and_plants_shop/cake.db" } }
  const wrong = {}
  for (const style of ["minimal", "cake"]) {
    const tab = await open(long, { width: 320, style })
    try {
      const found = await tab.page.locator('main [data-slot="card"]').evaluateAll((cards) => cards.flatMap((card) => {
        const inner = (el) => el.getBoundingClientRect().right - parseFloat(getComputedStyle(el).paddingRight)
        const content = card.querySelector('[data-slot="card-content"]') ?? card, past = []
        const edge = inner(content), off = Math.round(card.getBoundingClientRect().right - inner(card.closest("main")))
        if (off > 0) past.push(`a card ${off}px past the page's`)
        const texts = document.createTreeWalker(card, NodeFilter.SHOW_TEXT)
        for (let node = texts.nextNode(); node; node = texts.nextNode()) {
          if (!node.textContent.trim() || node.parentElement.closest(".sr-only")) continue
          const range = document.createRange()
          range.selectNodeContents(node)
          let right = range.getBoundingClientRect().right // where its words end, or what cuts them off (with "…")
          for (let box = node.parentElement; box !== card; box = box.parentElement) {
            if (getComputedStyle(box).overflowX !== "visible") right = Math.min(right, box.getBoundingClientRect().right)
          }
          const by = Math.round(right - edge)
          if (by > 0) past.push(`${node.textContent.trim().slice(0, 60)}: ${by}px`)
        }
        return past
      }))
      if (found.length) wrong[style] = found
    } finally { await tab.close() }
  }
  assert.deepEqual(wrong, {})
})

test("a change is posted at once with only its field, and the page shows cake's answer", async () => {
  const tab = await open()
  try {
    const page = tab.page
    await page.getByRole("switch", { name: "Extra automation detection" }).click()
    await page.getByRole("radio", { name: "90 days" }).click()
    await page.getByText("Sessions older than 90 days are deleted every night").waitFor({ timeout: WAIT_MS })
    await page.getByLabel("Your website's domain").fill("shop.example.org")
    await page.getByRole("button", { name: "Save" }).first().click()
    await page.waitForFunction(() => document.querySelector("#site-domain + button")?.disabled === true)
    assert.deepEqual(tab.posts, [{ hook_dom: true }, { retention_days: 90 }, { site_domain: "shop.example.org" }])
    assert.equal(await page.getByRole("switch", { name: "Extra automation detection" }).getAttribute("aria-checked"), "true")
  } finally { await tab.close() }
})

test("Your shop posts the paths that changed, trimmed, in one save, then has nothing more to save", async () => {
  const tab = await open()
  try {
    const page = tab.page
    const shop = page.locator('[data-slot="card"]', { has: page.getByText(WORDS.shop.title, { exact: true }) })
    for (const [key, { example }] of Object.entries(WORDS.shop.fields)) {
      assert.equal(await shop.getByLabel(WORDS.shop.fields[key].label, { exact: true }).inputValue(), settings[key])
      assert.equal(await shop.getByLabel(WORDS.shop.fields[key].label, { exact: true }).getAttribute("placeholder"), example)
    }
    const save = shop.getByRole("button", { name: "Save" })
    assert.equal(await save.isDisabled(), true)
    await shop.getByLabel(WORDS.shop.fields.shop_cart_paths.label, { exact: true }).fill("/basket")
    await shop.getByLabel(WORDS.shop.fields.shop_order_paths.label, { exact: true }).fill(" /thank-you ")
    await save.click()
    await page.waitForFunction(() => [...document.querySelectorAll("button")].filter((b) => b.textContent === "Save").every((b) => b.disabled))
    assert.deepEqual(tab.posts, [{ shop_cart_paths: "/basket", shop_order_paths: "/thank-you" }])
    assert.equal(await shop.getByLabel(WORDS.shop.fields.shop_order_paths.label, { exact: true }).inputValue(), "/thank-you")
  } finally { await tab.close() }
})

test("a refused Your shop save says why above the cards and keeps what was typed to correct", async () => {
  const tab = await open()
  try {
    const page = tab.page, refused = []
    await page.route("**/api/settings", (route) => {  // registered last, so asked first: cake refuses every save
      if (route.request().method() !== "POST") return route.fallback()
      refused.push(JSON.parse(route.request().postData()))
      return route.fulfill({ status: 400, json: { error: REFUSED } })
    })
    const shop = page.locator('[data-slot="card"]', { has: page.getByText(WORDS.shop.title, { exact: true }) })
    const order = shop.getByLabel(WORDS.shop.fields.shop_order_paths.label, { exact: true })
    await order.fill("thank-you")
    await shop.getByRole("button", { name: "Save" }).click()
    const alert = page.getByRole("alert").filter({ hasText: REFUSED })
    await alert.waitFor({ timeout: WAIT_MS })
    assert.deepEqual(refused, [{ shop_order_paths: "thank-you" }])
    assert.ok((await alert.boundingBox()).y < (await shop.boundingBox()).y, "the refusal is above the cards")
    assert.equal(await order.inputValue(), "thank-you")
    assert.equal(await shop.getByRole("button", { name: "Save" }).isDisabled(), false)
    assert.deepEqual(tab.posts, [])
  } finally { await tab.close() }
})

test("a selector list the browser can't read isn't posted; one it reads is", async () => {
  const tab = await open()
  try {
    const page = tab.page, input = page.getByLabel("Mask elements")
    const save = page.locator("#hide + button")
    await input.fill("#address {")
    assert.equal(await save.isDisabled(), true)
    assert.equal(await input.getAttribute("aria-invalid"), "true")
    await page.getByText("Enter CSS selectors supported by this browser.", { exact: false }).waitFor({ timeout: WAIT_MS })
    await input.fill(" .account-email, #address, .card-number ")
    await save.click()
    await page.waitForFunction(() => document.querySelector("#hide + button")?.disabled === true)
    assert.deepEqual(tab.posts, [{ hide_selectors: ".account-email, #address, .card-number" }])
  } finally { await tab.close() }
})

test("where visits come from is asked again while the page is open, and the form stays as it is", async () => {
  const waiting = { ...settings, refresh_ms: 200, sources: { ...settings.sources, site: "waiting" }, last_seen: { ...settings.last_seen, site: null } }
  const tab = await open(waiting)
  try {
    const page = tab.page
    await page.getByLabel("Your website's domain").fill("typed.example")
    tab.swap({ ...settings, site_domain: "other.example", last_seen: { ...settings.last_seen, site: "Today 10:00" } })
    await page.getByText("Last received: Today 10:00").waitFor({ timeout: WAIT_MS })
    assert.equal(await page.getByLabel("Your website's domain").inputValue(), "typed.example", "what was being typed stays")
    assert.equal(tab.posts.length, 0)
  } finally { await tab.close() }
})

test("on this computer, the page says public visitors need AgentCake on a server", async () => {
  const tab = await open({ ...settings, route: "this_computer" })
  try {
    assert.ok((await text(tab.page)).includes("On this computer"))
    await tab.page.getByText("This computer can't receive data from public visits.", { exact: false }).waitFor({ timeout: WAIT_MS })
  } finally { await tab.close() }
})

test("freeing space says it deletes the oldest replays of every kind once less than the share left by /api/settings is left", async () => {
  const configured = settings.storage.free_to_pct, other = configured - 15
  for (const [freeAt, otherAt] of [[configured, other], [other, configured]]) {
    const tab = await open({ ...settings, storage: { ...settings.storage, free_to_pct: freeAt } })
    try {
      const page = await text(tab.page)
      assert.ok(page.includes(`When less than ${100 - freeAt}% of the budget is left, ${NAME} deletes the oldest replays from all session types.`), String(freeAt))
      assert.ok(!page.includes(`When less than ${100 - otherAt}% of the budget is left`))
      assert.doesNotMatch(page, /Human sessions with no activity|keep their replays/, "one rule, no kind of session kept")
    } finally { await tab.close() }
  }
})

test("lists past their age limit warn and give the command; a full budget says new replays aren't stored", async () => {
  const late = { ...settings, lists: { ...settings.lists, age_days: 45, stale: true },
    storage: { ...settings.storage, used_bytes: settings.budget_mb * 1024 * 1024, replays_stopped: "budget" } }
  const tab = await open(late)
  try {
    const page = tab.page
    await page.getByText(`These lists are more than ${late.lists.max_age_days} days old.`).waitFor({ timeout: WAIT_MS })
    assert.ok((await page.locator("pre").allInnerTexts()).includes(late.lists.update_command))
    await page.getByText("All remaining replays belong to active sessions", { exact: false }).waitFor({ timeout: WAIT_MS })
  } finally { await tab.close() }
})

test("the automatic updates switch posts its setting alone; off, the row names the command", async () => {
  const tab = await open()
  try {
    const page = tab.page, toggle = page.getByRole("switch", { name: WORDS.autoUpdate.title })
    await toggle.click()
    await page.waitForFunction(() => document.querySelector('[role="switch"][aria-label="Automatic updates"]')?.getAttribute("aria-checked") === "false")
    assert.deepEqual(tab.posts, [{ lists_auto_update: false }])
    const [before, , after] = WORDS.autoUpdate.off(settings.lists.update_command, settings.lists.city_database)
    assert.ok((await text(page)).includes(`${before}${settings.lists.update_command}${after}`))
  } finally { await tab.close() }
})

test("on a server that doesn't read the visitor's address, the update names the lists only, as it downloads only them", async () => {
  const tab = await open({ ...settings, route: "server", lists: { ...settings.lists, city_database: false } })
  try {
    const shown = await text(tab.page)
    assert.ok(shown.includes(WORDS.autoUpdate.on(false)))
    assert.ok(!shown.includes("city database"))
  } finally { await tab.close() }
})

test("a failed update says why and that it runs again; failed updates in a row warn and give the command", async () => {
  const failed = { ...settings, lists: { ...settings.lists, last_update: { when: "Today 03:12", ok: false, error: "https://api.github.com/repos/x/y/commits/main: timed out" }, failures: 1, failing: false } }
  const tab = await open(failed)
  try {
    const page = tab.page, shown = await text(page)
    assert.ok(shown.includes(WORDS.autoUpdate.lastFailed("Today 03:12", failed.lists.last_update.error)))
    assert.ok(shown.includes(WORDS.autoUpdate.retry(NAME)))
    assert.ok(!shown.includes(WORDS.autoUpdate.failing("1")), "one failure is not a warning")
  } finally { await tab.close() }
  const failing = { ...failed, lists: { ...failed.lists, failures: 2, failing: true } }
  const again = await open(failing)
  try {
    const page = again.page
    await page.getByText(WORDS.autoUpdate.failing("2")).waitFor({ timeout: WAIT_MS })
    assert.ok((await page.locator("pre").allInnerTexts()).includes(failing.lists.update_command))
    assert.ok(!(await text(page)).includes(WORDS.autoUpdate.retry(NAME)), "failing: the warning gives the command instead")
  } finally { await again.close() }
})

test("Delete all data asks first, then posts /api/delete for every session", async () => {
  const tab = await open()
  try {
    const page = tab.page
    await page.getByRole("button", { name: "Delete all data" }).click()
    await page.getByRole("dialog", { name: "Delete all sessions" }).waitFor({ timeout: WAIT_MS })
    await page.getByRole("button", { name: "Cancel" }).click()
    await page.getByRole("dialog").waitFor({ state: "detached", timeout: WAIT_MS })
    assert.deepEqual(tab.deletes, [], "Cancel deletes nothing")
    await page.getByRole("button", { name: "Delete all data" }).click()
    await page.getByRole("dialog").getByRole("button", { name: "Delete", exact: true }).click()
    await page.getByText(/· 0 sessions$/).waitFor({ timeout: WAIT_MS })
    assert.deepEqual(tab.deletes, [{ all: true }])
  } finally { await tab.close() }
})

test("Delete all data says in its own words when it fails, and keeps the Dialog when a backup or the log is left", async () => {
  const tab = await open()
  try {
    const page = tab.page
    const clean = { error: null, log_cleared: true }
    const replies = [
      { status: 500, json: { error: "database is locked" } },
      { json: { sessions: [{ found: true }], database: clean, backups: [{ ...clean, rows: 0, error: "database is locked" }], log_lines: 0 } },
    ]
    await page.route("**/api/delete", (route) => route.fulfill(replies.shift()))
    await page.getByRole("button", { name: "Delete all data" }).click()
    const dialog = page.getByRole("dialog", { name: "Delete all sessions" })
    await dialog.getByRole("button", { name: "Delete", exact: true }).click()
    const failed = dialog.getByRole("alert").filter({ hasText: WORDS.deleteSession.retry })
    await failed.waitFor({ timeout: WAIT_MS })
    assert.doesNotMatch(await failed.innerText(), /database is locked/, "no database text on the page")
    await dialog.getByRole("button", { name: "Delete", exact: true }).click()
    await dialog.getByRole("alert").filter({ hasText: "Some data may still be in the database, a backup or cake.log." }).waitFor({ timeout: WAIT_MS })
    assert.equal(await dialog.isVisible(), true, "the Dialog stays, so Delete can run again")
    assert.equal(replies.length, 0)
  } finally { await tab.close() }
})
