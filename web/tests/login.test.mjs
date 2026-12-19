// The login in front of the dashboard at a web address, in Chromium against the built app, with the dashboard's
// answers made here as its server makes them (web/README.md): GET /api/login, POST /api/login and /api/logout, and a
// 401 for any other /api request without a login (a 503 while no password is set), each sentence the server's own
// (agentcake/data/api.en.json). Until this browser logs in, every page, opened at its own address, shows the login page
// and nothing else is asked; logging in, by the button or by Enter, posts the email address and the password as typed
// once and opens the page that was asked for, its whole address kept; the eye shows the password and hides it again,
// posting nothing; what the server says about a press that didn't log in shows as it says it, in red when it refused
// the email address or the password, else as a warning, the email address kept; with no account set up, or logging in
// closed, there is no form; while no account is set up, the page asks for one: in the registration card's form until
// this data folder has registered, which posts the account to /api/signup and then the registration, as shown, to
// /api/register, and opens the page asked for, logged in, without the registration card (also when the registration
// couldn't be sent: Continue); once the folder has registered, in the login card's short form, which posts the account
// alone; what the server says about an account it didn't set up shows in red with the form kept and the password
// emptied, and once someone else set one up the login form shows with its sentence; "Forgot password?", on the login
// card only, shows the server's sentence on setting a new password on the server as a note under the card, after Log
// out too; another answer to GET /api/login shows what failed, and Try again asks again; a request answered 401 brings
// the login page back with the server's sentence, unless it was sent before the latest login, and a login page already
// shown keeps what it says; Log out ends the login, says what stopped it when it didn't, and its answer never undoes
// what came after it. The dashboard is opened at a name of its own, as at its dashboard_url (shots.mjs
// DASHBOARD_NAME). The local page, at 127.0.0.1 or localhost (the samples' server), asks nothing about a login: no
// Log out, and nothing in the console (where a 404 shows as an error). At another name, a 404 to GET /api/login (the
// samples' server) opens the pages as on the local page: one top bar and one loading note from the start, and no
// login page or error while it asks.
// Usage: node --test tests/
import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { after, before, test } from "node:test"
import { DASHBOARD_NAME } from "../scripts/shots.mjs"
import { openTab, sample, startApp } from "./app.mjs"

const WAIT_MS = 15000
const data = (name) => JSON.parse(readFileSync(new URL(`../../agentcake/data/${name}.json`, import.meta.url), "utf8"))
const PRODUCT = data("product"), API = data("api.en"), LIMITS = data("login")
/** A sentence of the server's with its {fields} filled in, as Python's str.format fills them. */
const fill = (sentence, values) => sentence.replace(/\{(\w+)\}/g, (_, key) => String(values[key]))
const REGISTER = sample("register")
const COMMANDS = fill(API.login.commands, {
  docker: fill(API.login.docker, { command: PRODUCT.command }), systemd: fill(API.login.systemd, { command: PRODUCT.command }),
})
/** What the server says (api/login.py, dashboard_server.py). */
const SAYS = {
  noPassword: fill(API.errors.no_password, { url: "https://cake.example" }),
  short: "The password must have at least 15 characters.", // agentcake/data/copy.en.json, the command's own rule
  badEmail: API.errors.register_bad_email,
  notSent: fill(API.errors.register_unreachable, { name: PRODUCT.name, host: "tartini.ai", reason: "timed out" }),
  taken: fill(API.errors.password_taken, { commands: COMMANDS }),
  reset: fill(API.login.reset, { commands: COMMANDS }),
  closed: fill(API.errors.login_closed, { tries: LIMITS.total_tries, commands: COMMANDS }),
  incorrect: API.errors.wrong_password,
  wrongCurrent: API.errors.wrong_current_password,
  noneSent: API.errors.bad_password,
  waits: fill(API.errors.address_waits, { wait: fill(API.login.minutes[1], { n: LIMITS.address_wait_minutes }) }),
  logIn: API.errors.log_in,
  otherHost: fill(API.errors.dashboard_host, { name: PRODUCT.name, url: "https://cake.example" }),
  otherPage: fill(API.errors.cross_site, { name: PRODUCT.name }),
}
const UNREACHABLE = `Can't reach ${PRODUCT.name}. Make sure it's running, and then try again.`
const TITLE = `Log in to ${PRODUCT.name}`, CREATE_TITLE = "Create your account", WELCOME = `Welcome to ${PRODUCT.name}`
const { email: EMAIL, password: PASSWORD } = sample("login-payload"), FIRST = sample("signup-payload")
/** The version of the words of the registration card with the account in it (src/lib/registration.ts). */
const ACCOUNT_CONSENT_VERSION = "2026-12-09"
const LOGGED_IN = { json: { logged_in: true } }, LOGGED_OUT = { json: { logged_in: false } }, NO_ANSWER = "no answer"
const NO_PASSWORD = 503, CLOSED = 403
const SESSION_TITLE = sample("session").title
const DOMAIN = sample("settings").site_domain

let app
before(async () => { app = await startApp() })
after(() => app?.close())

/** A page of the samples' server opened at another name. The local page answers only at 127.0.0.1, localhost and [::1]
 *  (agentcake/site_origin.py), the dashboard at a web address only at dashboard_url's name, never one of those
 *  (defaults.json): DASHBOARD_NAME stands for it. [::1] is not opened here: the samples' server listens on 127.0.0.1. */
const at = (name, route) => app.url(route).replace("//127.0.0.1:", `//${name}:`)
const dashboardUrl = (route) => at(DASHBOARD_NAME, route)
const LOCAL_NAMES = ["127.0.0.1", "localhost"]

/** A tab on the dashboard at a web address, its answers made here: GET /api/login says whether this browser has a login
 *  (`get` gives another answer, or NO_ANSWER for none), POST /api/login answers post() (a login by default; NO_ANSWER for
 *  none), POST /api/logout answers logout() (the login ends), either of them now or once a later() answer is given, and
 *  any other /api request is a 401 without a login, else the samples' answer (`answers`: { path: sample } to give
 *  another). A 503 or a 403 to either login request (no account set up, or logging in closed) is, as on the server, the
 *  answer to every GET /api/login after it, and a 503 to every other request too. Every GET /api/login is counted
 *  (loginAsked), every POST and every other request noted. With passwordSet false, GET /api/login says no account is
 *  set up, and whether this data folder has registered (registered) with the registration's rules, until POST
 *  /api/signup, which answers signup() (a login by default), sets one up; POST /api/register answers register() (a
 *  registration by default); POST /api/password, with a login, answers password() (a change by default). `style` is the
 *  look the browser picked, the default when it picked none. */
async function openDashboard({ style, loggedIn = false, passwordSet = true, registered = true, get, post = () => LOGGED_IN, signup = () => LOGGED_IN, register = () => ({ json: REGISTER }), password = () => LOGGED_IN, logout = () => LOGGED_OUT, answers = {} } = {}) {
  const tab = await openTab(app, { style })
  const dashboard = { loggedIn, passwordSet, shut: null, loginAsked: 0, posts: [], asked: [] }
  const rules = { email_pattern: REGISTER.email_pattern, email_max_chars: REGISTER.email_max_chars, company_max_chars: REGISTER.company_max_chars }
  const answer = (route, made) => (made === NO_ANSWER ? route.abort("failed") : route.fulfill(made))
  const shuts = (made) => { if (made?.status === NO_PASSWORD || made?.status === CLOSED) dashboard.shut = made }
  await tab.page.route("**/api/**", async (route) => {
    const request = route.request(), path = new URL(request.url()).pathname.replace(/^.*\/api\//, "")
    if (request.method() === "POST") dashboard.posts.push({ path, body: request.postData(), type: request.headers()["content-type"] })
    if (path === "login" && request.method() === "GET") {
      dashboard.loginAsked += 1
      const made = get?.() ?? dashboard.shut ?? { json: !dashboard.passwordSet ? { logged_in: false, password_set: false, registered, ...rules }
        : dashboard.loggedIn ? { logged_in: true, password_set: true, email: EMAIL, reset: SAYS.reset } : { logged_in: false, password_set: true, reset: SAYS.reset } }
      shuts(made)
      return answer(route, made)
    }
    if (path === "login") {
      const made = await post()
      if (made === LOGGED_IN) dashboard.loggedIn = true
      shuts(made)
      return answer(route, made)
    }
    if (path === "signup") {
      const made = await signup()
      if (made === LOGGED_IN) dashboard.loggedIn = dashboard.passwordSet = true
      return answer(route, made)
    }
    if (path === "password") {
      if (!dashboard.loggedIn) return route.fulfill({ status: 401, json: { error: SAYS.logIn } })
      const made = await password()
      if (made?.status === 401) dashboard.loggedIn = false
      return answer(route, made)
    }
    if (path === "register" && request.method() === "POST") {
      if (!dashboard.loggedIn) return route.fulfill({ status: 401, json: { error: SAYS.logIn } })
      return answer(route, await register())
    }
    if (path === "logout") {
      const made = await logout()
      if (made === LOGGED_OUT) dashboard.loggedIn = false
      return answer(route, made)
    }
    dashboard.asked.push(path)
    if (dashboard.shut?.status === NO_PASSWORD) return route.fulfill(dashboard.shut)
    if (!dashboard.loggedIn) return route.fulfill({ status: 401, json: { error: SAYS.logIn } })
    return answers[path] ? route.fulfill({ json: sample(answers[path]) }) : route.fallback()
  })
  return { ...tab, dashboard }
}

/** An answer given when the test says: `answer` for openDashboard's post or logout, give(made) to give it. */
function later() {
  let give
  const answer = new Promise((done) => { give = done })
  return { answer, give }
}

/** The first request a route sees, held: `asked` is it once it came; letGo(answer) fulfils it with `answer`, or lets it
 *  through to the next handler (none: the samples' server). Later requests go through at once. */
function holdFirst() {
  let first = null, came
  const asked = new Promise((done) => { came = done })
  return {
    asked,
    handle: (route) => {
      if (first) return route.fallback()
      first = route
      came(route.request())
    },
    letGo: (answer) => (answer ? first.fulfill(answer) : first.fallback()),
  }
}

/** Two frames: what the page does with an answer it just had is on screen. */
const drawn = (page) => page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))))
/** How an Alert looks, by its variant's classes (components/ui/alert.tsx): "destructive" (red) or "warn". */
const look = (alert) => alert.evaluate((shown) =>
  (shown.classList.contains("text-destructive") ? "destructive" : shown.classList.contains("bg-warn-soft") ? "warn" : shown.className))

const loginShown = (page) => page.getByRole("heading", { name: TITLE, level: 1 }).waitFor({ timeout: WAIT_MS })
const createShown = (page) => page.getByRole("heading", { name: CREATE_TITLE, level: 1 }).waitFor({ timeout: WAIT_MS })
const createButton = (page) => page.getByRole("button", { name: "Create account", exact: true })
const pageShown = (page, name) => page.getByRole("heading", { name, level: 1 }).waitFor({ timeout: WAIT_MS })
const form = (page) => page.getByRole("form", { name: TITLE })
const email = (page) => page.getByLabel("Email address")
const field = (page) => page.getByLabel("Password", { exact: true })
const eye = (page) => page.getByRole("button", { name: /^(Show|Hide) password$/ })
const forgot = (page) => page.getByRole("button", { name: "Forgot password?" })
const button = (page) => page.getByRole("button", { name: "Log in", exact: true })
/** What has the cursor: "email", "password", or another element's type or tag. */
const focused = (page) => page.evaluate(() => document.activeElement?.getAttribute("type") ?? document.activeElement?.tagName)
const logOut = (page) => page.getByRole("button", { name: "Log out" })
const tryAgain = (page) => page.getByRole("button", { name: "Try again" })

async function logIn(page, password = PASSWORD, address = EMAIL) {
  await email(page).fill(address)
  await field(page).fill(password)
  await button(page).click()
}

test("the local page, at 127.0.0.1 or localhost, asks nothing about a login: the pages open with no Log out, and nothing goes to the console", async () => {
  for (const name of LOCAL_NAMES) {
    const tab = await openTab(app)
    try {
      const errors = []
      tab.page.on("console", (message) => { if (message.type() === "error") errors.push(message.text()) })
      await tab.page.goto(at(name, "#/settings"))
      await pageShown(tab.page, "Settings")
      await drawn(tab.page)
      assert.deepEqual(tab.requests.filter((url) => new URL(url).pathname.endsWith("/api/login")), [], `at ${name}, nothing asked about a login`)
      assert.equal(await logOut(tab.page).count(), 0)
      assert.deepEqual(errors, [], `at ${name}, nothing in the console`)
    } finally { await tab.close() }
  }
})

test("at another name, a 404 to GET /api/login opens the pages as on the local page: no login page or error while it asks, and no Log out", async () => {
  const tab = await openTab(app)
  try {
    const login = holdFirst()
    await tab.page.route("**/api/login", login.handle)
    await tab.page.goto(dashboardUrl("#/settings"))
    await login.asked
    await drawn(tab.page)
    assert.equal(await tab.page.getByRole("heading", { name: TITLE }).count(), 0, "no login page while it asks")
    assert.equal(await field(tab.page).count(), 0)
    assert.equal(await tryAgain(tab.page).count(), 0, "no error while it asks")
    const answered = tab.page.waitForResponse((response) => response.url().endsWith("/api/login"))
    await login.letGo() // the samples' server answers, as the local page does
    assert.equal((await answered).status(), 404)
    await pageShown(tab.page, "Settings")
    assert.equal(await field(tab.page).count(), 0)
    assert.equal(await logOut(tab.page).count(), 0)
  } finally { await tab.close() }
})

test("when GET /api/login is a 404, the top bar and the loading note the page opens with stay while the pages open", async () => {
  const tab = await openTab(app)
  try {
    const login = holdFirst(), registration = holdFirst()
    await tab.page.route("**/api/login", login.handle)
    await tab.page.route("**/api/register", registration.handle)
    await tab.page.goto(dashboardUrl("#/settings"))
    await login.asked
    const bar = tab.page.getByRole("banner"), note = tab.page.locator('[data-page="loading"]')
    for (const element of [bar, note]) await element.evaluate((shown) => { shown.dataset.probe = "first" })
    const which = (element) => element.evaluate((shown) => shown.dataset.probe ?? "drawn again")
    await login.letGo() // the samples' server: 404, the local page
    await registration.asked
    assert.equal(await which(note), "first", "the loading note the page opened with")
    await registration.letGo()
    await pageShown(tab.page, "Settings")
    assert.equal(await which(bar), "first", "the top bar the page opened with")
  } finally { await tab.close() }
})

test("without a login, every page, opened at its own address, shows the login page, and nothing else is asked", async () => {
  const tab = await openDashboard()
  try {
    const routes = ["#/", "#/dashboard", "#/sessions", "#/sessions/7f3a-c1", "#/settings", "#/components"]
    for (const [n, route] of routes.entries()) {
      await tab.page.goto("about:blank") // the page opened anew: a goto that changes only the hash would not load it
      await tab.page.goto(dashboardUrl(route))
      await loginShown(tab.page)
      assert.equal(tab.dashboard.loginAsked, n + 1, `${route}: it asked whether there is a login`)
      assert.equal(await tab.page.getByRole("heading", { level: 1 }).count(), 1, `${route}: the login page alone`)
      assert.ok(await email(tab.page).isVisible(), route)
      assert.equal(await email(tab.page).getAttribute("autocomplete"), "username", route)
      assert.ok(await field(tab.page).isVisible(), route)
      assert.equal(await field(tab.page).getAttribute("type"), "password", route)
      assert.equal(await field(tab.page).getAttribute("autocomplete"), "current-password", route)
      assert.equal(await logOut(tab.page).count(), 0, route)
    }
    assert.equal(await focused(tab.page), "email", "the cursor is in the email address")
    assert.equal(await button(tab.page).isDisabled(), true, "nothing typed")
    await field(tab.page).fill("x")
    assert.equal(await button(tab.page).isDisabled(), true, "no email address")
    await email(tab.page).fill(EMAIL)
    assert.equal(await button(tab.page).isDisabled(), false)
    assert.deepEqual(tab.dashboard.asked, [], "no page asked for its data")
    assert.deepEqual(tab.dashboard.posts, [])
  } finally { await tab.close() }
})

test("logging in posts the email address and the password as typed and opens the page that was asked for, its whole address kept, with Log out", async () => {
  const opened = [ // the address, its page's heading, and what only that page shows
    ["#/settings", "Settings"], ["#/sessions/7f3a-c1", SESSION_TITLE],
    ["#/sessions?filter=agent", "Session replay", (page) => page.getByRole("radiogroup", { name: "Human involvement" })],
  ]
  for (const [route, heading, only] of opened) {
    const tab = await openDashboard()
    try {
      await tab.page.goto(dashboardUrl(route))
      await loginShown(tab.page)
      await logIn(tab.page)
      await pageShown(tab.page, heading)
      if (only) await only(tab.page).waitFor({ timeout: WAIT_MS }) // the agents' chips: the list kept its filter
      const posted = [{ path: "login", body: JSON.stringify({ email: EMAIL, password: PASSWORD }), type: "application/json" }]
      assert.deepEqual(tab.dashboard.posts, posted, route)
      assert.equal(new URL(tab.page.url()).hash, route)
      assert.ok(await logOut(tab.page).isVisible(), route)
    } finally { await tab.close() }
  }
})

test("Enter logs in as the button does, and pressing again while the login is on its way posts nothing more", async () => {
  for (const press of ["Enter", "a double click"]) {
    const answer = later()
    const tab = await openDashboard({ post: () => answer.answer })
    try {
      await tab.page.goto(dashboardUrl("#/settings"))
      await loginShown(tab.page)
      await email(tab.page).fill(EMAIL)
      await field(tab.page).fill(PASSWORD)
      const sent = tab.page.waitForRequest((request) => request.url().endsWith("/api/login") && request.method() === "POST")
      if (press === "Enter") await field(tab.page).press("Enter")
      else await button(tab.page).dblclick()
      await sent
      await drawn(tab.page)
      assert.equal(await button(tab.page).getAttribute("aria-busy"), "true", `${press}: on its way`)
      assert.equal(await field(tab.page).isDisabled(), true, `${press}: the field is off while it is on its way`)
      assert.equal(await button(tab.page).isDisabled(), true, `${press}: the button too`)
      await tab.page.keyboard.press("Enter") // wherever the cursor is now
      await button(tab.page).click({ force: true }) // a press on the button while it is off
      await drawn(tab.page)
      assert.equal(tab.dashboard.posts.length, 1, `${press}: one post while it is on its way`)
      answer.give(LOGGED_IN)
      await pageShown(tab.page, "Settings")
      assert.equal(tab.dashboard.posts.length, 1, `${press}: one post`)
    } finally { await tab.close() }
  }
})

test("a login the server refuses, and an address that waits, are said as the server says them; the form stays, the password emptied", async () => {
  const refusals = [ // the answer, and how its sentence looks: red for a password refused, a warning for a wait
    [{ status: 401, json: { error: SAYS.incorrect } }, "destructive"],
    [{ status: 400, json: { error: SAYS.noneSent } }, "destructive"], // made up to reach it: the page sends no empty password
    [{ status: 429, headers: { "Retry-After": "900" }, json: { error: SAYS.waits } }, "warn"],
  ]
  const answers = refusals.map(([made]) => made)
  const tab = await openDashboard({ post: () => answers.shift() })
  try {
    await tab.page.goto(dashboardUrl("#/"))
    await loginShown(tab.page)
    for (const [{ json: { error: said } }, looks] of refusals) {
      await logIn(tab.page, "not the dashboard password")
      const alert = form(tab.page).getByRole("alert")
      await alert.filter({ hasText: said }).waitFor({ timeout: WAIT_MS })
      assert.equal(await alert.innerText(), said)
      assert.equal(await look(alert), looks, said)
      assert.equal(await field(tab.page).inputValue(), "", "typed again")
      assert.equal(await email(tab.page).inputValue(), EMAIL, "the email address stays")
      assert.equal(await focused(tab.page), "password", "the cursor is back in the password")
    }
    assert.equal(tab.dashboard.posts.length, refusals.length)
  } finally { await tab.close() }
})

test("with logging in closed, or a 503 from an older server, the login page says what the server says and has no form", async () => {
  for (const [said, status] of [[SAYS.noPassword, NO_PASSWORD], [SAYS.closed, CLOSED]]) {
    const tab = await openDashboard({ get: () => ({ status, json: { error: said } }) })
    try {
      await tab.page.goto(dashboardUrl("#/dashboard"))
      await loginShown(tab.page)
      const alert = tab.page.locator("main").getByRole("alert")
      assert.equal(await alert.innerText(), said)
      assert.equal(await look(alert), "warn", `${status}: a warning`)
      assert.equal(await field(tab.page).count(), 0, `${status}: no field`)
      assert.equal(await button(tab.page).count(), 0, `${status}: no button`)
      assert.deepEqual(tab.dashboard.asked, [], `${status}: nothing else asked`)
    } finally { await tab.close() }
  }
})

test("logging in closed, or no password set any more, while the page was open takes the form away and says how to set it", async () => {
  for (const [said, status] of [[SAYS.closed, CLOSED], [SAYS.noPassword, NO_PASSWORD]]) {
    const tab = await openDashboard({ post: () => ({ status, json: { error: said } }) })
    try {
      await tab.page.goto(dashboardUrl("#/"))
      await loginShown(tab.page)
      await logIn(tab.page)
      const alert = tab.page.locator("main").getByRole("alert")
      await alert.filter({ hasText: said }).waitFor({ timeout: WAIT_MS })
      await drawn(tab.page)
      assert.equal(await alert.innerText(), said, `${status}: as the server says it`)
      assert.equal(await look(alert), "warn", `${status}: a warning`)
      assert.equal(await field(tab.page).count(), 0, `${status}: no field`)
      assert.equal(await button(tab.page).count(), 0, `${status}: no button`)
      assert.deepEqual(tab.dashboard.asked, [], `${status}: nothing else asked`)
    } finally { await tab.close() }
  }
})

test("a press that gets no answer says so and keeps the form", async () => {
  const tab = await openDashboard({ post: () => NO_ANSWER })
  try {
    await tab.page.goto(dashboardUrl("#/"))
    await loginShown(tab.page)
    await logIn(tab.page)
    const alert = form(tab.page).getByRole("alert")
    await alert.filter({ hasText: UNREACHABLE }).waitFor({ timeout: WAIT_MS })
    assert.equal(await look(alert), "warn")
    assert.ok(await field(tab.page).isVisible())
    assert.deepEqual(tab.dashboard.asked, [], "nothing else asked")
  } finally { await tab.close() }
})

test("an answer to whether there is a login that says neither shows what failed, and Try again follows the next answer", async () => {
  const answers = [{ status: 421, json: { error: SAYS.otherHost } }, NO_ANSWER]
  const tab = await openDashboard({ get: () => answers.shift() }) // then the server's own: no login
  try {
    await tab.page.goto(dashboardUrl("#/settings"))
    for (const said of [SAYS.otherHost, UNREACHABLE]) {
      await tab.page.getByRole("heading", { name: `Unable to load ${PRODUCT.name}` }).waitFor({ timeout: WAIT_MS })
      await tab.page.locator("main").getByText(said).waitFor({ timeout: WAIT_MS })
      assert.equal(await field(tab.page).count(), 0, said)
      await tryAgain(tab.page).click()
    }
    await loginShown(tab.page)
    assert.equal(tab.dashboard.loginAsked, 3)
    assert.equal(await tab.page.getByRole("heading", { name: "Settings", level: 1 }).count(), 0, "the pages stay shut")
    assert.deepEqual(tab.dashboard.asked, [], "nothing else asked")
  } finally { await tab.close() }
})

test("a request answered 401 brings the login page back with what the server said, and logging in again opens the page asked for", async () => {
  const tab = await openDashboard({ loggedIn: true })
  try {
    await tab.page.goto(dashboardUrl("#/settings"))
    await pageShown(tab.page, "Settings")
    const from = tab.dashboard.asked.length // what was asked while the login held
    const loginAsked = tab.dashboard.loginAsked // the gate's, and Settings' own for the account's email address
    tab.dashboard.loggedIn = false // the login ended (14 days, or a new password set on the server)
    await tab.page.goto(dashboardUrl("#/sessions"))
    await loginShown(tab.page)
    const alert = form(tab.page).getByRole("alert")
    await alert.filter({ hasText: SAYS.logIn }).waitFor({ timeout: WAIT_MS })
    assert.equal(await look(alert), "warn")
    assert.equal(await tab.page.getByRole("heading", { name: "Session replay", level: 1 }).count(), 0)
    assert.equal(tab.dashboard.loginAsked, loginAsked, "the 401 brought it: the page didn't ask again")
    assert.ok(tab.dashboard.asked.slice(from).some((path) => path.startsWith("sessions")), "the sessions page asked, answered 401")
    await logIn(tab.page)
    await pageShown(tab.page, "Session replay")
    assert.equal(new URL(tab.page.url()).hash, "#/sessions")
  } finally { await tab.close() }
})

test("a 401 to the top bar's own request brings the login page back, as one to a page's request does", async () => {
  const tab = await openDashboard({ loggedIn: true })
  try {
    const setup = holdFirst() // the top bar's /api/setup (the settings page asks for none)
    await tab.page.route("**/api/setup", setup.handle)
    await tab.page.goto(dashboardUrl("#/settings"))
    await pageShown(tab.page, "Settings")
    await setup.asked
    tab.dashboard.loggedIn = false // the login ended while it was on its way, and no login came after it
    await setup.letGo({ status: 401, json: { error: SAYS.logIn } })
    await loginShown(tab.page)
    const alert = form(tab.page).getByRole("alert")
    await alert.filter({ hasText: SAYS.logIn }).waitFor({ timeout: WAIT_MS })
    assert.equal(await look(alert), "warn")
  } finally { await tab.close() }
})

test("a 401 to a request sent before a login, answered after it, leaves the page open", async () => {
  const tab = await openDashboard({ loggedIn: true })
  try {
    const setup = holdFirst() // the top bar's /api/setup: sent with no AbortSignal, so it outlives its page
    await tab.page.route("**/api/setup", setup.handle)
    await tab.page.goto(dashboardUrl("#/settings"))
    await pageShown(tab.page, "Settings")
    const late = await setup.asked
    tab.dashboard.loggedIn = false // the login ended while it was on its way
    await tab.page.goto(dashboardUrl("#/sessions"))
    await loginShown(tab.page)
    await logIn(tab.page)
    await pageShown(tab.page, "Session replay")
    const finished = tab.page.waitForEvent("requestfinished", { predicate: (request) => request === late })
    await setup.letGo({ status: 401, json: { error: SAYS.logIn } })
    await finished
    await drawn(tab.page)
    assert.equal(await tab.page.getByRole("heading", { name: TITLE, level: 1 }).count(), 0, "no login page after the login")
    assert.ok(await tab.page.getByRole("heading", { name: "Session replay", level: 1 }).isVisible())
    tab.dashboard.loggedIn = false // and once this login ends, a request sent after it brings the login page back
    await tab.page.goto(dashboardUrl("#/settings"))
    await loginShown(tab.page)
    await form(tab.page).getByRole("alert").filter({ hasText: SAYS.logIn }).waitFor({ timeout: WAIT_MS })
  } finally { await tab.close() }
})

test("a 401 that comes while the login page shows leaves what it says as it is", async () => {
  const answers = [{ status: 401, json: { error: SAYS.incorrect } }]
  const tab = await openDashboard({ loggedIn: true, post: () => answers.shift() })
  try {
    const setup = holdFirst() // the top bar's /api/setup: sent with no AbortSignal, so it outlives its page
    await tab.page.route("**/api/setup", setup.handle)
    await tab.page.goto(dashboardUrl("#/settings"))
    await pageShown(tab.page, "Settings")
    const late = await setup.asked
    tab.dashboard.loggedIn = false // the login ended while it was on its way
    await tab.page.goto(dashboardUrl("#/sessions"))
    await loginShown(tab.page)
    await logIn(tab.page, "not the dashboard password")
    const alert = form(tab.page).getByRole("alert")
    await alert.filter({ hasText: SAYS.incorrect }).waitFor({ timeout: WAIT_MS })
    const finished = tab.page.waitForEvent("requestfinished", { predicate: (request) => request === late })
    await setup.letGo({ status: 401, json: { error: SAYS.logIn } })
    await finished
    await drawn(tab.page)
    assert.equal(await alert.innerText(), SAYS.incorrect, "what the login page said stays")
    assert.ok(await field(tab.page).isVisible())
  } finally { await tab.close() }
})

test("an answer to the top bar's request from before a login, coming after it, leaves the website's address in the top bar", async () => {
  const tab = await openDashboard({ loggedIn: true })
  try {
    const settings = holdFirst() // the top bar's /api/settings, asked as the pages open (the sessions page asks for none)
    await tab.page.route("**/api/settings", settings.handle)
    await tab.page.goto(dashboardUrl("#/sessions"))
    await pageShown(tab.page, "Session replay")
    const late = await settings.asked
    tab.dashboard.loggedIn = false // the login ended while it was on its way
    await tab.page.goto(dashboardUrl("#/dashboard"))
    await loginShown(tab.page)
    await logIn(tab.page)
    const address = tab.page.getByRole("banner").getByText(DOMAIN)
    await address.waitFor({ timeout: WAIT_MS }) // asked again once the login opened the pages
    const finished = tab.page.waitForEvent("requestfinished", { predicate: (request) => request === late })
    await settings.letGo({ status: 401, json: { error: SAYS.logIn } })
    await finished
    await drawn(tab.page)
    assert.ok(await address.isVisible(), "the website's address stays in the top bar")
  } finally { await tab.close() }
})

/** The widths the top bar is checked at (px): the smallest phones, today's, a tablet held upright, desktops. */
const BAR_WIDTHS = [320, 344, 360, 375, 390, 430, 640, 768, 1024, 1280]

/** What is out of place in the top bar: a link or a button past its edges, which the page cuts off, or over another. */
const barOutOfPlace = (page) => page.locator("header > div").evaluate((bar) => {
  const around = bar.getBoundingClientRect(), { paddingLeft, paddingRight } = getComputedStyle(bar)
  const left = around.left + parseFloat(paddingLeft), right = around.right - parseFloat(paddingRight)
  const parts = [...bar.querySelectorAll("a, button")].map((el) => ({ name: el.getAttribute("aria-label") ?? el.textContent.trim(), box: el.getBoundingClientRect() }))
  return parts.flatMap(({ name, box }, i) => {
    const past = Math.round(Math.max(box.right - right, left - box.left)), next = parts[i + 1]
    return [...(past > 0 ? [`${name}: ${past}px past the bar`] : []), ...(next && next.box.left < box.right - 0.5 ? [`${name} over ${next.name}`] : [])]
  })
})

test("the top bar keeps all it has in view on every screen, Log out and a long website address too", async () => {
  const wrong = {}, domain = "flowers-and-garden-plants.shop.example.com"
  for (const style of ["minimal", "cake"]) {
    const tab = await openDashboard({ loggedIn: true, style })
    await tab.page.route("**/api/settings", (route) => route.fulfill({ json: { ...sample("settings"), site_domain: domain } }))
    try {
      await tab.page.goto(dashboardUrl("#/settings"))
      await pageShown(tab.page, "Settings")
      for (const width of BAR_WIDTHS) {
        await tab.page.setViewportSize({ width, height: 900 })
        for (const part of [tab.page.getByRole("link", { name: domain }), logOut(tab.page)]) await part.waitFor({ timeout: WAIT_MS })
        const found = await barOutOfPlace(tab.page)
        if (found.length) wrong[`${style} at ${width}px`] = found
      }
    } finally { await tab.close() }
  }
  assert.deepEqual(wrong, {})
})

test("Log out ends the login and shows the login page", async () => {
  const tab = await openDashboard({ loggedIn: true })
  try {
    await tab.page.goto(dashboardUrl("#/settings"))
    await pageShown(tab.page, "Settings")
    await logOut(tab.page).click()
    await loginShown(tab.page)
    assert.deepEqual(tab.dashboard.posts, [{ path: "logout", body: "{}", type: "application/json" }])
    assert.equal(await logOut(tab.page).count(), 0)
  } finally { await tab.close() }
})

test("a Log out that gets no answer says so, and Try again ends the login, the page not coming back meanwhile", async () => {
  const second = later()
  const answers = [NO_ANSWER, second.answer]
  const tab = await openDashboard({ loggedIn: true, logout: () => answers.shift() })
  try {
    await tab.page.goto(dashboardUrl("#/settings"))
    await pageShown(tab.page, "Settings")
    await logOut(tab.page).click()
    await tab.page.getByRole("heading", { name: "Unable to log out" }).waitFor({ timeout: WAIT_MS })
    assert.ok((await tab.page.locator("main").innerText()).includes(UNREACHABLE))
    const again = tab.page.getByRole("button", { name: "Try again" })
    await again.click()
    await drawn(tab.page)
    assert.equal(await tab.page.getByRole("heading", { name: "Unable to log out" }).count(), 1, "the error stays while it is on its way")
    assert.equal(await again.isDisabled(), true, "Try again is on its way")
    assert.equal(await tab.page.getByRole("heading", { name: "Settings", level: 1 }).count(), 0, "the page doesn't come back meanwhile")
    second.give(LOGGED_OUT)
    await loginShown(tab.page)
    assert.equal(tab.dashboard.posts.filter((p) => p.path === "logout").length, 2)
  } finally { await tab.close() }
})

test("a Log out the server refuses says what it said, the login holding, and Try again ends it", async () => {
  const answers = [{ status: 403, json: { error: SAYS.otherPage } }, LOGGED_OUT]
  const tab = await openDashboard({ loggedIn: true, logout: () => answers.shift() })
  try {
    await tab.page.goto(dashboardUrl("#/settings"))
    await pageShown(tab.page, "Settings")
    await logOut(tab.page).click()
    await tab.page.getByRole("heading", { name: "Unable to log out" }).waitFor({ timeout: WAIT_MS })
    await tab.page.locator("main").getByText(SAYS.otherPage).waitFor({ timeout: WAIT_MS })
    await drawn(tab.page)
    const logOuts = () => tab.dashboard.posts.filter((posted) => posted.path === "logout").length
    assert.equal(await tab.page.getByRole("heading", { name: TITLE }).count(), 0, "the login holds: no login page")
    assert.equal(await field(tab.page).count(), 0, "and no form")
    assert.equal(logOuts(), 1)
    await tryAgain(tab.page).click()
    await loginShown(tab.page)
    assert.equal(logOuts(), 2, "Try again sent it again")
  } finally { await tab.close() }
})

test("a 401 while Log out is on its way shows the login page as Log out does, and the Log out's late answer leaves it as it is", async () => {
  const answer = later()
  const tab = await openDashboard({ loggedIn: true, logout: () => answer.answer })
  try {
    await tab.page.goto(dashboardUrl("#/settings"))
    await pageShown(tab.page, "Settings")
    const sent = tab.page.waitForEvent("request", { predicate: (request) => request.url().endsWith("/api/logout") })
    await logOut(tab.page).click()
    const request = await sent
    tab.dashboard.loggedIn = false // the login ended meanwhile, and the next page's request is answered 401
    await tab.page.goto(dashboardUrl("#/sessions"))
    await loginShown(tab.page)
    await drawn(tab.page)
    assert.equal(await form(tab.page).getByRole("alert").count(), 0, "the owner asked to log out: nothing said of a login that ended")
    const failed = tab.page.waitForEvent("requestfailed", { predicate: (failing) => failing === request })
    answer.give(NO_ANSWER)
    await failed
    await drawn(tab.page)
    assert.ok(await field(tab.page).isVisible(), "the login page stays")
    assert.equal(await tab.page.getByRole("heading", { name: "Unable to log out" }).count(), 0)
  } finally { await tab.close() }
})

test("the eye shows the password as typed and hides it again, its label saying what it does next, and posts nothing", async () => {
  const tab = await openDashboard()
  try {
    await tab.page.goto(dashboardUrl("#/"))
    await loginShown(tab.page)
    await field(tab.page).fill(PASSWORD)
    assert.equal(await eye(tab.page).getAttribute("aria-label"), "Show password")
    assert.equal(await eye(tab.page).getAttribute("aria-pressed"), "false")
    await eye(tab.page).click()
    assert.equal(await field(tab.page).getAttribute("type"), "text", "shown")
    assert.equal(await field(tab.page).inputValue(), PASSWORD, "as typed")
    assert.equal(await eye(tab.page).getAttribute("aria-label"), "Hide password")
    assert.equal(await eye(tab.page).getAttribute("aria-pressed"), "true")
    await eye(tab.page).click()
    assert.equal(await field(tab.page).getAttribute("type"), "password", "hidden again")
    assert.equal(await eye(tab.page).getAttribute("aria-label"), "Show password")
    await drawn(tab.page)
    assert.deepEqual(tab.dashboard.posts, [], "the eye posts nothing")
  } finally { await tab.close() }
})

test("Forgot password? shows how to set a new password on the server, as the server says it, under the card, after Log out too", async () => {
  const resetNote = (page) => page.locator("main").getByRole("alert").filter({ hasText: SAYS.reset })
  const tab = await openDashboard({ loggedIn: true })
  try {
    await tab.page.goto(dashboardUrl("#/settings"))
    await pageShown(tab.page, "Settings")
    await logOut(tab.page).click()
    await loginShown(tab.page)
    await drawn(tab.page)
    assert.equal(await resetNote(tab.page).count(), 0, "hidden until asked for")
    assert.equal(await forgot(tab.page).getAttribute("aria-expanded"), "false")
    await forgot(tab.page).click()
    await resetNote(tab.page).waitFor({ timeout: WAIT_MS })
    assert.equal(await resetNote(tab.page).innerText(), SAYS.reset)
    assert.equal(await forgot(tab.page).getAttribute("aria-expanded"), "true")
    assert.equal(await resetNote(tab.page).evaluate((shown) => shown.classList.contains("bg-human-soft")), true, "an info note")
    assert.equal(await form(tab.page).getByRole("alert").count(), 0, "under the card, not in the form")
    assert.ok(SAYS.reset.includes(fill(API.login.docker, { command: PRODUCT.command })), "the Docker Compose command in full")
    assert.ok(SAYS.reset.includes(fill(API.login.systemd, { command: PRODUCT.command })), "the systemd command in full")
    await forgot(tab.page).click()
    assert.equal(await resetNote(tab.page).count(), 0, "a second press hides it")
    assert.deepEqual(tab.dashboard.posts.map(({ path }) => path), ["logout"], "nothing posted")
  } finally { await tab.close() }
})

test("with no account set up and this data folder registered, the short form asks for the email address and a password, posts both as typed, and opens the page asked for, logged in", async () => {
  const tab = await openDashboard({ passwordSet: false })
  try {
    await tab.page.goto(dashboardUrl("#/settings"))
    await createShown(tab.page)
    assert.equal(await tab.page.getByRole("heading", { level: 1 }).count(), 1, "the card alone")
    assert.equal(await field(tab.page).getAttribute("autocomplete"), "new-password")
    assert.equal(await field(tab.page).getAttribute("type"), "password")
    assert.ok(await tab.page.getByText("Use at least 15 characters.").isVisible(), "the rule under the password")
    assert.equal(await tab.page.getByLabel(/again/i).count(), 0, "typed once: no second field")
    assert.equal(await button(tab.page).count(), 0, "no Log in")
    assert.equal(await forgot(tab.page).count(), 0, "no Forgot password?")
    assert.equal(await tab.page.locator("main").getByRole("alert").count(), 0, "no note while no account is set up")
    assert.equal(await focused(tab.page), "email", "the cursor is in the email address")
    assert.equal(await createButton(tab.page).isDisabled(), true, "nothing typed")
    await email(tab.page).fill(FIRST.email)
    assert.equal(await createButton(tab.page).isDisabled(), true, "no password")
    await field(tab.page).fill(FIRST.password)
    assert.equal(await createButton(tab.page).isDisabled(), false)
    await field(tab.page).press("Enter")
    await pageShown(tab.page, "Settings")
    assert.deepEqual(tab.dashboard.posts, [{ path: "signup", body: JSON.stringify(FIRST), type: "application/json" }])
    assert.equal(new URL(tab.page.url()).hash, "#/settings")
    assert.ok(await logOut(tab.page).isVisible())
  } finally { await tab.close() }
})

test("an account the server refuses is said in red, the form kept and the password emptied; one set up by someone else first shows the login form with what the server says", async () => {
  const refusals = [
    [{ status: 400, json: { error: SAYS.short } }, "destructive"],
    [{ status: 400, json: { error: SAYS.badEmail } }, "destructive"],
    [{ status: 429, headers: { "Retry-After": "900" }, json: { error: SAYS.waits } }, "warn"],
  ]
  const answers = [...refusals.map(([made]) => made), { status: 409, json: { error: SAYS.taken } }]
  const tab = await openDashboard({ passwordSet: false, signup: () => answers.shift() })
  try {
    await tab.page.goto(dashboardUrl("#/settings"))
    await createShown(tab.page)
    await email(tab.page).fill(FIRST.email)
    for (const [{ json: { error: said } }, looks] of refusals) {
      await field(tab.page).fill("short one")
      await createButton(tab.page).click()
      const alert = tab.page.getByRole("form", { name: CREATE_TITLE }).getByRole("alert")
      await alert.filter({ hasText: said }).waitFor({ timeout: WAIT_MS })
      assert.equal(await alert.innerText(), said)
      assert.equal(await look(alert), looks, said)
      assert.equal(await field(tab.page).inputValue(), "", "typed again")
      assert.equal(await email(tab.page).inputValue(), FIRST.email, "the email address stays")
      assert.equal(await focused(tab.page), "password", "the cursor is back in the password")
    }
    await field(tab.page).fill(FIRST.password)
    await createButton(tab.page).click()
    await loginShown(tab.page)
    const alert = form(tab.page).getByRole("alert")
    assert.equal(await alert.innerText(), SAYS.taken)
    assert.equal(await look(alert), "warn")
    assert.equal(await createButton(tab.page).count(), 0, "the login form")
    await logIn(tab.page)
    await pageShown(tab.page, "Settings")
    assert.deepEqual(tab.dashboard.posts.map(({ path }) => path), ["signup", "signup", "signup", "signup", "login"])
    assert.deepEqual(tab.dashboard.asked.filter((path) => path === "signup"), [])
  } finally { await tab.close() }
})

/** The registration card with the account in it, filled in: the email address, the password, the company, and product
 *  updates ticked. */
async function fillAccount(page) {
  await email(page).fill(` ${FIRST.email} `)
  await field(page).fill(FIRST.password)
  await page.getByLabel("Company (optional)").fill("Example Shop")
  await page.getByRole("checkbox").check()
}
const ACCOUNT_REGISTRATION = JSON.stringify({ email: FIRST.email, company: "Example Shop", product_updates: true, consent_version: ACCOUNT_CONSENT_VERSION }, null, 2)

test("with no account set up and this data folder not registered, the registration card asks for the account too: one press sets it up, registers as shown, and opens the page asked for without asking again", async () => {
  const tab = await openDashboard({ passwordSet: false, registered: false })
  try {
    await tab.page.goto(dashboardUrl("#/sessions")) // a page that doesn't ask for the registration itself, as Settings does
    await pageShown(tab.page, WELCOME)
    assert.equal(await tab.page.getByRole("heading", { level: 1 }).count(), 1, "the card alone")
    assert.ok(await tab.page.getByText("You log in with this email address.").isVisible(), "the email address is the login name")
    assert.equal(await email(tab.page).getAttribute("autocomplete"), "username")
    assert.equal(await field(tab.page).getAttribute("autocomplete"), "new-password")
    assert.equal(await tab.page.getByRole("button", { name: "Register and continue" }).count(), 0)
    assert.equal(await createButton(tab.page).isDisabled(), true, "nothing typed")
    await fillAccount(tab.page)
    assert.equal(await createButton(tab.page).isDisabled(), false)
    await tab.page.getByRole("button", { name: "View registration data" }).click()
    const shown = await tab.page.getByLabel("Registration data").locator("pre").innerText()
    assert.equal(shown, ACCOUNT_REGISTRATION, "the registration as it is posted, the password not in it")
    await createButton(tab.page).click()
    await pageShown(tab.page, "Session replay")
    assert.deepEqual(tab.dashboard.posts, [
      { path: "signup", body: JSON.stringify(FIRST), type: "application/json" },
      { path: "register", body: ACCOUNT_REGISTRATION, type: "application/json" },
    ], "the account first, then the registration as shown")
    assert.deepEqual(tab.dashboard.asked.filter((path) => path === "register"), [], "the registration card doesn't ask again")
    assert.ok(await logOut(tab.page).isVisible())
  } finally { await tab.close() }
})

test("an account set up whose registration couldn't be sent says so, and Continue opens the page asked for without the registration card", async () => {
  const tab = await openDashboard({ passwordSet: false, registered: false, register: () => ({ status: 502, json: { error: SAYS.notSent } }) })
  try {
    await tab.page.goto(dashboardUrl("#/sessions"))
    await pageShown(tab.page, WELCOME)
    await fillAccount(tab.page)
    await createButton(tab.page).click()
    const alert = tab.page.getByRole("alert").filter({ hasText: SAYS.notSent })
    await alert.waitFor({ timeout: WAIT_MS })
    assert.ok((await alert.innerText()).endsWith(`Your account is set up. ${SAYS.notSent} ${PRODUCT.name} doesn't retry the registration automatically. `
      + `The registration form appears again the next time you open ${PRODUCT.name}.`), "the account is set up; only the registration wasn't sent")
    assert.ok(!(await alert.innerText()).includes("doesn't keep your details"), "nothing says the account wasn't kept")
    assert.equal(await look(alert), "warn")
    await tab.page.getByRole("button", { name: "Continue" }).click()
    await pageShown(tab.page, "Session replay")
    assert.deepEqual(tab.dashboard.posts.map(({ path }) => path), ["signup", "register"])
    assert.deepEqual(tab.dashboard.asked.filter((path) => path === "register"), [], "the registration card doesn't ask again")
    assert.ok(await logOut(tab.page).isVisible())
  } finally { await tab.close() }
})

test("an account the registration card's sign-up refuses is said in red, the rest kept and the password emptied; one set up first by someone else shows the login form", async () => {
  const answers = [{ status: 400, json: { error: SAYS.short } }, { status: 409, json: { error: SAYS.taken } }]
  const tab = await openDashboard({ passwordSet: false, registered: false, signup: () => answers.shift() })
  try {
    await tab.page.goto(dashboardUrl("#/settings"))
    await pageShown(tab.page, WELCOME)
    await fillAccount(tab.page)
    await createButton(tab.page).click()
    const alert = tab.page.getByRole("form", { name: WELCOME }).getByRole("alert")
    await alert.filter({ hasText: SAYS.short }).waitFor({ timeout: WAIT_MS })
    assert.equal(await look(alert), "destructive")
    assert.equal(await field(tab.page).inputValue(), "", "typed again")
    assert.equal(await email(tab.page).inputValue(), FIRST.email, "the email address stays (a browser drops an email field's spaces)")
    assert.equal(await tab.page.getByLabel("Company (optional)").inputValue(), "Example Shop", "the company stays")
    assert.equal(await focused(tab.page), "password", "the cursor is back in the password")
    await field(tab.page).fill(FIRST.password)
    await createButton(tab.page).click()
    await loginShown(tab.page)
    assert.equal(await form(tab.page).getByRole("alert").innerText(), SAYS.taken)
    assert.deepEqual(tab.dashboard.posts.map(({ path }) => path), ["signup", "signup"], "no registration without an account")
  } finally { await tab.close() }
})

test("after the first login, the registration card comes first, as on the local page", async () => {
  const tab = await openDashboard({ answers: { register: "register/first-run" } })
  try {
    await tab.page.goto(dashboardUrl("#/dashboard"))
    await loginShown(tab.page)
    await logIn(tab.page)
    await pageShown(tab.page, `Welcome to ${PRODUCT.name}`)
    assert.ok(await logOut(tab.page).isVisible(), "the top bar stays, with Log out")
  } finally { await tab.close() }
})

/** Settings' "Your account" on the dashboard at a web address. */
const account = (page) => page.getByRole("form", { name: "Change password" })
const accountTitle = (page) => page.locator("[data-slot=card-title]", { hasText: "Your account" })
const current = (page) => page.getByLabel("Current password")
const fresh = (page) => page.getByLabel("New password")
const changeButton = (page) => page.getByRole("button", { name: "Change password", exact: true })
const NEW_PASSWORD = "copper lantern autumn meadow"

async function openAccount(options) {
  const tab = await openDashboard({ loggedIn: true, ...options })
  await tab.page.goto(dashboardUrl("#/settings"))
  await pageShown(tab.page, "Settings")
  await accountTitle(tab.page).waitFor({ timeout: WAIT_MS })
  return tab
}

test("Settings at a web address shows the account's email address, and Change password posts both passwords as typed; this browser stays logged in", async () => {
  const tab = await openAccount()
  try {
    const card = tab.page.locator("[data-slot=card]").filter({ has: accountTitle(tab.page) })
    assert.ok(await card.getByText(EMAIL, { exact: true }).isVisible(), "the email address")
    assert.ok(await card.getByText("You log in with this email address.").isVisible())
    assert.equal(await account(tab.page).locator('input[autocomplete="username"]').inputValue(), EMAIL, "for a password manager")
    assert.equal(await current(tab.page).getAttribute("autocomplete"), "current-password")
    assert.equal(await fresh(tab.page).getAttribute("autocomplete"), "new-password")
    assert.equal(await changeButton(tab.page).isDisabled(), true, "nothing typed")
    await current(tab.page).fill(PASSWORD)
    assert.equal(await changeButton(tab.page).isDisabled(), true, "no new password")
    await fresh(tab.page).fill(NEW_PASSWORD)
    await changeButton(tab.page).click()
    const done = account(tab.page).getByRole("alert")
    await done.filter({ hasText: "Password changed." }).waitFor({ timeout: WAIT_MS })
    assert.equal(await done.innerText(), "Password changed. Every other browser is logged out.")
    assert.deepEqual(tab.dashboard.posts, [{ path: "password", body: JSON.stringify({ current: PASSWORD, password: NEW_PASSWORD }), type: "application/json" }])
    assert.equal(await current(tab.page).inputValue(), "", "emptied")
    assert.equal(await fresh(tab.page).inputValue(), "", "emptied")
    assert.ok(await logOut(tab.page).isVisible(), "still logged in")
    assert.equal(tab.dashboard.loginAsked, 2, "the gate's answer, and the page's for the email address")
  } finally { await tab.close() }
})

test("a change the server refuses is said as the server says it, in red for an incorrect current password, the fields emptied and the cursor in the current password", async () => {
  const refusals = [
    [{ status: 400, json: { error: SAYS.wrongCurrent } }, "destructive"],
    [{ status: 400, json: { error: SAYS.short } }, "destructive"],
    [{ status: 429, headers: { "Retry-After": "900" }, json: { error: SAYS.waits } }, "warn"],
    [{ status: 403, json: { error: SAYS.closed } }, "warn"],
  ]
  const answers = refusals.map(([made]) => made)
  const tab = await openAccount({ password: () => answers.shift() })
  try {
    for (const [{ json: { error: said } }, looks] of refusals) {
      await current(tab.page).fill("not the current one")
      await fresh(tab.page).fill(NEW_PASSWORD)
      await changeButton(tab.page).click()
      const alert = account(tab.page).getByRole("alert")
      await alert.filter({ hasText: said }).waitFor({ timeout: WAIT_MS })
      assert.equal(await alert.innerText(), said)
      assert.equal(await look(alert), looks, said)
      assert.equal(await current(tab.page).inputValue(), "")
      assert.equal(await fresh(tab.page).inputValue(), "")
      assert.equal(await tab.page.evaluate(() => document.activeElement?.getAttribute("autocomplete")), "current-password", said)
    }
    assert.ok(await logOut(tab.page).isVisible(), "still logged in")
  } finally { await tab.close() }
})

test("a change answered 401 brings the login page back, as any request does", async () => {
  const tab = await openAccount({ password: () => ({ status: 401, json: { error: SAYS.logIn } }) })
  try {
    await current(tab.page).fill(PASSWORD)
    await fresh(tab.page).fill(NEW_PASSWORD)
    await changeButton(tab.page).click()
    await loginShown(tab.page)
    await form(tab.page).getByRole("alert").filter({ hasText: SAYS.logIn }).waitFor({ timeout: WAIT_MS })
  } finally { await tab.close() }
})

test("Forgot password? at the current password shows how to set a new password on the server", async () => {
  const tab = await openAccount()
  try {
    const note = account(tab.page).getByRole("alert").filter({ hasText: SAYS.reset })
    assert.equal(await note.count(), 0)
    await forgot(tab.page).click()
    await note.waitFor({ timeout: WAIT_MS })
    assert.equal(await note.innerText(), SAYS.reset)
    assert.deepEqual(tab.dashboard.posts, [], "nothing posted")
  } finally { await tab.close() }
})
