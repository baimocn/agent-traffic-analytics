// The dashboard at a web address, in every browser and on phones, whatever happens to its fonts and however long its
// server takes: the browser half of dashboard_matrix.py, which starts AgentCake and writes the results down. One row for
// each browser, device and scenario.
// Usage: node dashboard_matrix.mjs --url <the dashboard's address> [--through <port>] [--storage-state <file>]
//          [--browsers a,b] [--devices a,b] [--scenarios a,b] [--android yes] [--out <dir>] [--wait-ms <ms>]
//   --through        nothing answers at the address: its requests are handed to this port of 127.0.0.1, as Caddy does
//   --storage-state  Playwright's storage state with a login to the dashboard
//   --android        Chrome on the Android device or emulator adb sees, not the browsers of this computer
//   --out            keeps a screenshot of the login page and of the dashboard for each row
// Prints {"planned": [[browser, device, scenario], ...]}, then a line for each row as it ends:
//   {browser, version, device, scenario, result: "pass" | "fail" | "not run", problems, login_ms, dashboard_ms}
// Each row opens two pages:
//   the login page, with the server's own answers: it shows, and asks GET /api/login once (a local page, at 127.0.0.1,
//     has no login: login_ms is null);
//   the dashboard, drawn from the samples of web/src/data/fixtures (its login too, without --storage-state): it shows;
//     the browser has painted it (WebKit holds a page back that has little on it while a font is on its way);
//     every label of its charts is whole and clear of the others, an axis's numbers on one line; its text asks for its
//     own fonts; and in the end, in Minimal and in Cake, its headings, its buttons and its charts are where they are on
//     a page whose fonts came at once. Fonts that never come leave it in the fallback font, its labels whole.
// What a row does to the fonts must hold nothing up: there the page's clock is stopped, so that no wait with a time limit
// ever ends either. Where the server takes long, or the page's files don't come, the clock runs: once 10 seconds have
// passed, and not before, the page must say that it takes long. In no row may it say so in the end.
// It ends, its browsers closed, when its stdin does: whoever starts it keeps that open.
// playwright-core comes from CAKE_PLAYWRIGHT or web/node_modules/playwright-core, Chromium as chromium.mjs finds it, the
// others from Playwright's cache (npx playwright-core install chromium firefox webkit).
import { mkdir } from 'node:fs/promises'
import { createRequire } from 'node:module'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { charts, difference, differs, fontsIn, headings, onError, pick, pickMetric, press, settled } from '../../web/tests/look.mjs'
import { executablePath } from './chromium.mjs'
import { FACES, FONTS, SCENARIOS, answer, hosts } from './matrix_scenarios.mjs'

// Playwright's own screenshot waits for document.fonts.ready, which never comes here
process.env.PW_TEST_SCREENSHOT_NO_FONTS_READY = '1'

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..')
const args = Object.fromEntries(process.argv.slice(2).reduce((pairs, a, i, all) => (a.startsWith('--') ? [...pairs, [a.slice(2), all[i + 1]]] : pairs), []))
const playwright = createRequire(import.meta.url)(process.env.CAKE_PLAYWRIGHT || path.join(repo, 'web', 'node_modules', 'playwright-core'))
const WAIT_MS = Number(args['wait-ms'] || 20000) // a page shows within a second or two; this is for a computer under load
const LONG_MS = 10000 // after this a page says that it takes long (web/src/lib/slow.ts SLOW_MS)
const CLOCKS_MS = 50 // what the page's clock and this one's may differ by
const SLOWEST_FONTS_MS = 30000 // the scenario own-30s
const ROWS_AT_ONCE = args.android ? 1 : Math.max(2, Math.min(4, Math.floor(os.availableParallelism() / 2)))
const { address, local, login } = hosts(args)
const CHARTS = ['Top agents', 'Trends']
const ACTIVE_TIME = 'Active time spent' // the metric with the longest labels, "2.55 min"
const STYLES = ['minimal', 'cake'] // the first is what a browser shows that has picked none
const CODE = 'ui-monospace' // tokens.css --font-mono: the system's own, for code and numbers in lists
/** The two pages: where each is, and what shows once it is there. */
const PAGES = { login: ['', '#root input[type="email"]'], dashboard: ['#/dashboard', '.recharts-bar-rectangle path'] }

const DEVICES = [['chromium', 'desktop'], ['firefox', 'desktop'], ['webkit', 'desktop'], ['webkit', 'iPhone 15'],
  ['webkit', 'iPhone SE (3rd gen)'], ['chromium', 'Pixel 7'], ['chromium', 'Galaxy S24']]
const DESKTOP = { viewport: { width: 1280, height: 900 } }
/** A browser with web fonts switched off, as iOS's Lockdown Mode does. Playwright can't switch WebKit's off: there every
 *  font file comes as one it can't read (matrix_scenarios.mjs, refuse). */
const WITHOUT_FONTS = { chromium: { args: ['--disable-remote-fonts'] }, firefox: { firefoxUserPrefs: { 'gfx.downloadable_fonts.enabled': false } },
  android: { args: ['--disable-remote-fonts'] } }

const sleep = (ms) => new Promise((done) => setTimeout(done, ms))
const shows = (locator, ms = WAIT_MS) => locator.first().waitFor({ timeout: ms }).then(() => true, () => false)
/** What a page says that takes long (web/src/lib/words.ts slow). */
const saysSo = (page) => page.locator('#root').getByText(/is taking (longer than usual|a while)/).filter({ visible: true })
/** Whether a page that draws nothing says so within ms (web/index.html #not-drawn). */
const wordsShow = (page, ms) => page.waitForFunction(() => document.querySelector('#not-drawn span')?.checkVisibility({ opacityProperty: true, visibilityProperty: true }), null, { timeout: ms, polling: 100 })
  .then(() => true, () => false)
/** Whether the browser has put something of the page on the screen: what the page holds doesn't tell. */
const painted = (page) => Promise.race([sleep(WAIT_MS), page.evaluate(() => new Promise((done) => {
  new PerformanceObserver((list) => { if (list.getEntriesByName('first-contentful-paint').length) done(true) }).observe({ type: 'paint', buffered: true })
}))])
/** What the page asked for before counts no more: it is opened another time. */
const forget = (seen) => { for (const asked of [seen.fonts, seen.api]) asked.length = 0 }
const loadAgain = (page, seen) => { forget(seen); return page.reload({ waitUntil: 'commit' }) }
const hear = (page, problems) => onError(page, (message) => problems.push(`an error in the page: ${message}`))
const look = async (page) => [...await headings(page), ...await charts(page)]
const rests = (page) => settled(page, look, WAIT_MS)

/** What is wrong with the charts' labels: cut off at the chart's edge, an axis's number on two lines, or one over another
 *  (an agent's name may take two, and end with "…": top-agents.tsx). A label's place is its letters': as high as its font
 *  from the middle of its box, whose lines are higher, and in an SVG as long as its text, as Firefox's box has some px
 *  more on each side. */
const labelProblems = (page) => page.locator('[data-slot="chart"]').evaluateAll((charts, least) => [...(charts.length < least ? [`it has ${charts.length} charts`] : []), ...charts.flatMap((chart) => {
  const SLACK = 0.5, frame = chart.querySelector('svg.recharts-surface').getBoundingClientRect(), wrong = []
  const labels = [...chart.querySelectorAll('.recharts-cartesian-axis-tick-value, .recharts-label-list text, foreignObject span')].filter((el) => !el.querySelector('span')).map((el) => {
    const box = el.getBoundingClientRect(), look = getComputedStyle(el), drawn = el.namespaceURI.endsWith('svg')
    const spare = { x: drawn ? (box.width - el.getComputedTextLength()) / 2 : 0, y: ((drawn ? box.height : parseFloat(look.lineHeight) || 0) - parseFloat(look.fontSize)) / 2 }
    return { text: el.textContent.trim(), lines: el.querySelectorAll('tspan').length, left: box.left + spare.x, right: box.right - spare.x, top: box.top + Math.max(0, spare.y), bottom: box.bottom - Math.max(0, spare.y) }
  }).filter(({ text, left, right }) => text && right > left)
  if (labels.length < 4) wrong.push(`a chart has ${labels.length} labels`)
  for (const [i, one] of labels.entries()) {
    if (one.lines > 1) wrong.push(`"${one.text}" takes two lines`)
    if (one.left < frame.left - SLACK || one.right > frame.right + SLACK || one.top < frame.top - SLACK || one.bottom > frame.bottom + SLACK) wrong.push(`"${one.text}" is cut off`)
    for (const other of labels.slice(i + 1)) {
      const across = Math.min(one.right, other.right) - Math.max(one.left, other.left), down = Math.min(one.bottom, other.bottom) - Math.max(one.top, other.top)
      if (across > SLACK && down > SLACK) wrong.push(`"${one.text}" and "${other.text}" overlap`)
    }
  }
  return wrong
})], CHARTS.length)

/** Opens one of PAGES until it shows: how long that took (ms); or null, with what shows instead in problems. */
async function open(page, [route, selector], seen, scenario, problems) {
  if (!scenario.waits) {
    await page.clock.install()
    await page.clock.pauseAt(Date.now() + 60000)
  }
  hear(page, problems)
  const began = performance.now()
  await page.goto(`${address}/${route}`, { waitUntil: 'commit' }) // the load event waits for the fonts
  if (scenario.bare) {
    if (!await shows(page.locator(selector))) problems.push("without its stylesheet it doesn't open")
    seen.release()
    await loadAgain(page, seen)
  }
  if (await (scenario.waits ? saysItTakesLong(page, selector, began, seen, scenario, problems) : shows(page.locator(selector)))) {
    const ms = Math.round(performance.now() - began)
    if (!await painted(page)) problems.push('the browser has painted nothing of it')
    if (!seen.styled) problems.push('it is drawn before its stylesheet is there')
    return ms
  }
  const text = await page.evaluate(() => document.getElementById('root')?.innerText.trim() ?? '')
  problems.push(text ? `it doesn't open; it says: ${text.replace(/\s+/g, ' ').slice(0, 200)}` : `the page is still blank after ${Math.round(performance.now() - began)} ms`)
  return null
}

/** Whether the page shows in the end, although each of its steps takes long. Every time it says so, once the wait is
 *  past LONG_MS, with "Try again" (pressed where only that brings an answer); without its files it says so too. since:
 *  when the wait began, or a little before. */
async function saysItTakesLong(page, selector, since, seen, scenario, problems) {
  const there = page.locator(selector).first(), loading = page.locator('[data-page="loading"]'), note = saysSo(page).first(), again = page.getByRole('button', { name: 'Try again' })
  const inTime = () => {
    const ms = performance.now() - since
    if (ms < LONG_MS - CLOCKS_MS) problems.push(`it says that it takes long after ${Math.round(ms)} ms`)
  }
  if (scenario.blank) {
    if (await wordsShow(page, LONG_MS + WAIT_MS) && await painted(page)) inTime()
    else problems.push('without its files the page stays blank')
    if (await there.isVisible()) problems.push('it is drawn without its files')
    seen.release()
    if (scenario.reload) await loadAgain(page, seen)
    return shows(there)
  }
  for (let until = performance.now() + LONG_MS + WAIT_MS; performance.now() < until; await sleep(100)) {
    if (await there.isVisible() && !await loading.count()) {
      if (!seen.notices) problems.push('it never says that the answer takes long')
      return true
    }
    if (!await note.isVisible()) continue
    inTime()
    if (!await shows(again)) problems.push('it says that the answer takes long without "Try again"')
    since = performance.now()
    seen.notices += 1 // a slow answer may come now
    if (scenario.again) {
      seen.tries += 1
      await press(page, again.first(), WAIT_MS)
    }
    if (!await note.waitFor({ state: 'hidden', timeout: WAIT_MS }).then(() => true, () => false)) return false
    until = performance.now() + LONG_MS + WAIT_MS
  }
  return false
}

/** A page that shows says no more that it takes long, however long it stays open (an answer on its way as the clock
 *  jumps may bring the notice for a moment); and nothing it asked for waits unsaid. */
async function saysNoMore(page, seen, scenario, problems) {
  if (scenario.waits) await sleep(LONG_MS + 1000)
  else await page.clock.fastForward(2 * LONG_MS)
  await rests(page)
  if (!await saysSo(page).first().waitFor({ state: 'hidden', timeout: WAIT_MS }).then(() => true, () => false)) problems.push(`it still says: ${await saysSo(page).first().innerText()}`)
  if (await page.evaluate(() => document.getElementById('not-drawn')?.checkVisibility())) problems.push('it keeps the words of a page that draws nothing')
  const unsaid = [...new Set(seen.api)].filter((asked) => !seen.answered.has(asked))
  if (unsaid.length) problems.push(`it waits without a word for ${unsaid.join(', ')}`)
}

async function loginPage(page, seen, scenario, problems, shot) {
  const ms = await open(page, PAGES.login, seen, scenario, problems)
  if (ms !== null) {
    await saysNoMore(page, seen, scenario, problems)
    const times = scenario.again ? 2 : 1, asked = seen.api.join(', ')
    if (asked !== Array(times).fill(login).join(', ')) problems.push(`it asks ${asked || 'nothing'}`)
    const others = await othersFonts(page)
    if (others.length) problems.push(`its text asks for ${others}`)
  }
  await shot('login')
  return ms
}

/** Without a connection, when the page's own files are there (a browser keeps them) but nothing else comes: the page
 *  says so, and its "Try again" opens it once the connection is back. */
async function withoutConnection(context, [route, selector], seen, problems) {
  seen.offline = (pathname) => pathname.startsWith('/api/') || pathname.endsWith('.ttf')
  const page = await context.newPage()
  hear(page, problems)
  await page.goto(`${address}/${route}`, { waitUntil: 'commit' })
  const again = page.getByRole('button', { name: 'Try again' })
  if (!await shows(page.getByText(/^Can't reach /))) problems.push("without a connection it doesn't say so")
  seen.offline = null
  await press(page, again, WAIT_MS)
  if (!await shows(page.locator(selector))) problems.push('"Try again" doesn\'t open it')
  await page.close()
  forget(seen)
}

async function pickStyle(page, style) {
  await pick(page, page.getByRole('button', { name: /^Style: / }), page.getByRole('menuitemradio', { name: new RegExp(`^${style}$`, 'i') }), WAIT_MS)
  await page.getByRole('menuitemradio').first().waitFor({ state: 'detached', timeout: WAIT_MS })
  if (await page.evaluate(() => document.documentElement.dataset.style ?? 'cake') !== style) throw new Error(`it doesn't change to ${style}`)
  await page.mouse.move(0, 0)
}

/** The fonts that text on the page asks for first and that aren't its own. */
const othersFonts = (page) => page.evaluate((own) => {
  const texts = [...document.body.querySelectorAll('*')].filter((el) => el.getClientRects().length && [...el.childNodes].some((node) => node.nodeType === Node.TEXT_NODE && node.data.trim()))
  return [...new Set(texts.map((el) => getComputedStyle(el).fontFamily.split(',')[0].replace(/["']/g, '').trim()))].filter((name) => !own.includes(name))
}, [...FONTS, CODE])

/** Somebody else's faces on the page, asked for as the text of whoever brought them asks. */
async function askForTheOthers(page, scenario, problems) {
  const others = () => [...document.fonts].filter((face) => /^["']?Inter( var)?["']?$/.test(face.family))
  const held = await page.evaluate(`{ const faces = (${others})(); for (const face of faces) face.load().catch(() => {}); faces.length }`)
  const meant = scenario.faces.reduce((sum, face) => sum + FACES.get(face), 0)
  if (held !== meant) problems.push(`it holds ${held} faces of somebody else, not ${meant}`)
  if (!scenario.letters) return
  await page.waitForFunction(`Promise.all((${others})().map((face) => face.load())).then(() => true)`, null, { timeout: WAIT_MS })
    .catch((error) => problems.push(`the other letters don't come: ${firstLine(error)}`))
}

/** plain: how the dashboard looks in each style in this browser, on this device, with its fonts in time; the row
 *  "in-time" fills it in. */
async function dashboard(page, seen, scenario, problems, shot, plain) {
  const ms = await open(page, PAGES.dashboard, seen, scenario, problems)
  if (ms === null) return shot('dashboard').then(() => null)
  await saysNoMore(page, seen, scenario, problems)
  if (!scenario.waits) await page.clock.resume()
  /** The page at rest, its labels looked at; withoutFonts: none of its fonts is in, and it shows. */
  const now = async (when, withoutFonts) => {
    const there = await rests(page)
    problems.push(...(await labelProblems(page)).map((problem) => `${when}: ${problem}`))
    if (!withoutFonts) return there
    if (await page.evaluate(() => [...document.fonts].some((face) => /AgentCake /.test(face.family) && face.status === 'loaded'))) problems.push(`${when}: a font of its own is in`)
    if (plain[withoutFonts] && !difference(there, plain[withoutFonts])) problems.push(`${when}: it looks as with its fonts in`)
    return there
  }
  await now('sessions')
  await pickMetric(page, CHARTS, ACTIVE_TIME, WAIT_MS)
  if (scenario.faces) await askForTheOthers(page, scenario, problems)
  const styles = scenario.cakeFirst ? [...STYLES].reverse() : STYLES
  if (scenario.cakeFirst) await pickStyle(page, styles[0])
  if (scenario.late) {
    await now('before the fonts', styles[0])
    seen.release()
  }
  const byItself = seen.fonts.length // fontsIn() below loads them all
  for (const style of styles) {
    if (style !== styles[0]) await pickStyle(page, style)
    if (!scenario.never) await fontsIn(page, FONTS.length, SLOWEST_FONTS_MS + WAIT_MS)
    const expected = scenario.first || scenario.never ? null : plain[style]
    const found = expected && await differs(page, look, expected, WAIT_MS)
    const there = await now(style, scenario.never && style), moved = expected && !found && difference(there, expected)
    if (scenario.first) plain[style] = there
    else if (!plain[style]) problems.push(`${style}: nothing to compare it with: the row in-time failed`)
    if (found) problems.push(`${style}: not as with its fonts in time: ${found}`)
    if (moved) problems.push(`${style}: it changes again: ${moved}`)
    const others = await othersFonts(page)
    if (others.length) problems.push(`${style}: its text asks for ${others}`)
    if (await page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth)) problems.push(`${style}: it is wider than the screen`)
    await shot(`dashboard-${style}`)
  }
  if (scenario.first && !difference(plain.minimal, plain.cake)) problems.push('Minimal and Cake look the same')
  // bare: a browser may have them from the page's first load
  if (!scenario.never && !scenario.bare && (byItself !== FONTS.length || seen.fonts.length !== byItself || new Set(seen.fonts).size !== byItself)) problems.push(`it asks for its ${FONTS.length} fonts ${seen.fonts.length} times, ${byItself} by itself: ${seen.fonts}`)
  return ms
}

/** One row, each page in a fresh context of the browser on the device. */
async function row({ engine, device, name, fresh, plain }) {
  const scenario = SCENARIOS[name], found = { login_ms: null, dashboard_ms: null }, problems = []
  for (const part of local ? ['dashboard'] : ['login', 'dashboard']) {
    const said = []
    let context, seen
    try {
      context = await fresh(scenario, part === 'dashboard' ? args['storage-state'] : undefined)
      seen = await answer(context, scenario, { ...args, samples: part === 'dashboard', refuse: scenario.switchedOff && !WITHOUT_FONTS[engine] })
      if (scenario.offlineFirst) await withoutConnection(context, PAGES[part], seen, said)
      const page = await context.newPage()
      const shot = async (what) => { if (args.out) await page.screenshot({ path: path.join(args.out, `${[engine, device, name, what].join('-').replace(/[^\w-]+/g, '_')}.png`) }) }
      found[`${part}_ms`] = await (part === 'login' ? loginPage : dashboard)(page, seen, scenario, said, shot, plain)
    } catch (error) {
      said.push(inFull(error))
    } finally {
      seen?.release()
      await context?.close().catch(() => {})
    }
    problems.push(...new Set(said.map((problem) => `${part}: ${problem}`)))
  }
  return { ...found, result: problems.length ? 'fail' : 'pass', problems }
}
const firstLine = (error) => String(error.message || error).split('\n')[0]
/** An error with what Playwright adds of a step that took too long: what it waited for, and what was in its way. */
const inFull = (error) => [...new Set(String(error.message || error).replace(/\x1b\[\d+m/g, '').split('\n').map((line) => line.replace(/^[\s-]+/, '')).filter(Boolean))].join('; ')

/** A browser on a device: its version, fresh(scenario, storageState) for a context of it, close(). */
async function browserOn(engine, device) {
  const options = { colorScheme: 'light', reducedMotion: 'reduce', ignoreHTTPSErrors: true }
  if (engine === 'android') {
    const [phone] = await playwright._android.devices()
    if (!phone) throw new Error('adb sees no device')
    const version = (await phone.shell('dumpsys package com.android.chrome')).toString().match(/versionName=(\S+)/)?.[1]
    const fresh = async (scenario) => {
      const context = await phone.launchBrowser({ ...options, ...(scenario.switchedOff && WITHOUT_FONTS.android) })
      await context.addInitScript(() => { if (location.protocol.startsWith('http')) localStorage.clear() }) // one profile for every row
      return context
    }
    return { version, fresh, close: () => phone.close() }
  }
  const phone = playwright.devices[device]
  if (device !== 'desktop' && !phone) throw new Error(`this Playwright knows no ${device}`)
  const launch = (more) => playwright[engine].launch({ ...(engine === 'chromium' && { executablePath: executablePath() }), ...more })
  const browser = await launch(), opened = [browser]
  const fresh = async (scenario, storageState) => {
    let on = browser
    if (scenario.switchedOff && WITHOUT_FONTS[engine]) opened.push(on = await launch(WITHOUT_FONTS[engine]))
    return on.newContext({ ...options, ...(phone ?? DESKTOP), storageState })
  }
  return { version: browser.version(), fresh, close: () => Promise.all(opened.map((one) => one.close())) }
}

/** What to run: every browser and device with every scenario, or those named. */
function toRun() {
  const known = { browsers: DEVICES.map(([engine]) => engine), devices: DEVICES.map(([, device]) => device), scenarios: Object.keys(SCENARIOS) }
  const named = Object.fromEntries(Object.keys(known).map((list) => [list, args[list]?.split(',') ?? known[list]]))
  for (const [list, names] of Object.entries(named)) {
    const unknown = names.filter((name) => !known[list].includes(name))
    if (unknown.length) throw new Error(`none of the ${list} is called ${unknown.join(', ')}: ${[...new Set(known[list])].join(', ')}`)
  }
  const devices = args.android ? [['android', 'Android']] : DEVICES.filter(([engine, device]) => named.browsers.includes(engine) && named.devices.includes(device))
  if (!devices.length) throw new Error(`none of those browsers is on one of those devices: ${DEVICES.map((pair) => pair.join(' on ')).join(', ')}`)
  return devices.map(([engine, device]) => ({ engine, device, names: known.scenarios.filter((name) => SCENARIOS[name].first || named.scenarios.includes(name)) }))
}

/** Runs at most n of the jobs given to it at once, in the order given. */
function inTurn(n) {
  const waiting = []
  let running = 0
  const next = () => {
    if (running === n || !waiting.length) return
    running += 1
    waiting.shift()().finally(() => { running -= 1; next() })
  }
  return (job) => new Promise((resolve, reject) => { waiting.push(() => job().then(resolve, reject)); next() })
}

process.stdin.on('end', () => process.exit(1)).resume() // Playwright then closes its browsers and deletes their folders
process.stdin.unref?.()

const say = (value) => console.log(JSON.stringify(value))
const runs = toRun(), turn = inTurn(ROWS_AT_ONCE)
const waiting = args.android ? turn : inTurn(ROWS_AT_ONCE) // rows that mostly wait hold up no others (but a phone shows one page)
say({ planned: runs.flatMap(({ engine, device, names }) => names.map((name) => [engine, device, name])) })
if (args.out) await mkdir(args.out, { recursive: true })
await Promise.all(runs.map(async ({ engine, device, names }) => {
  const tell = (name, found, version = null) => say({ browser: engine, version, device, scenario: name, ...found })
  const opened = await turn(() => browserOn(engine, device)).catch((error) => ({ problem: firstLine(error) }))
  if (opened.problem) return names.forEach((name) => tell(name, { result: 'not run', problems: [opened.problem], login_ms: null, dashboard_ms: null }))
  const plain = {}, run = (name) => (SCENARIOS[name].waits ? waiting : turn)(async () => tell(name, await row({ engine, device, name, fresh: opened.fresh, plain }), opened.version))
  const [first, ...others] = names
  await run(first)
  await Promise.all(others.map(run))
  await opened.close()
}))
