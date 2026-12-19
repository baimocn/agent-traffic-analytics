// How a page looks, for a test that compares two of them: what its elements say and where they are, read once the page
// rests; and what goes wrong in its scripts. Used by fonts.test.mjs and not-drawn.test.mjs, and in every browser by
// tests/browser/dashboard_matrix.mjs.

const REST_MS = 500 // a page that has looked the same for this long has been drawn
const POLL_MS = 100
/** Two places count as one up to here: a page scrolled differently, or a phone's fraction of a pixel, moves a box by
 *  less than that. */
const SAME_PX = 0.2

const sleep = (ms) => new Promise((done) => setTimeout(done, ms))

/** Calls listener with what every error of the page's scripts says. "ResizeObserver loop" isn't one, though WebKit gives
 *  it as one: a size the page was told about has changed another, and the browser tells it about that in its next frame. */
export const onError = (page, listener) => page.on("pageerror", ({ message }) => { if (!message.startsWith("ResizeObserver loop")) listener(message) })

/** What the elements under `selector` that take any room say, and their box (x, y, width, height) from the corner of
 *  the block they are in; block: which of the page's it is. */
const places = (page, blocks, selector) => page.locator(blocks).evaluateAll((all, selector) => all.flatMap((block, i) => {
  const from = block.getBoundingClientRect()
  return [...block.querySelectorAll(selector)].map((el) => ({ el, box: el.getBoundingClientRect() })).filter(({ box }) => box.width || box.height)
    .map(({ el, box }) => ({ block: i, what: `${el.tagName} "${el.textContent}"`, box: [box.x - from.x, box.y - from.y, box.width, box.height] }))
}), selector)

/** The charts, each a block: their labels, names, values, bars and lines, but for the line under the pointer, which
 *  recharts can keep after the pointer has left. */
export const charts = (page) => places(page, '[data-slot="chart"]', "text, tspan, foreignObject span, path:not(.recharts-tooltip-cursor), line")
export const headings = (page) => places(page, "main", 'h1, h2, [data-slot="card-title"], [data-slot="button"]')

const same = (one, other) => one.block === other.block && one.what === other.what && one.box.every((n, i) => Math.abs(n - other.box[i]) <= SAME_PX)
const said = (place) => (place ? `${place.what} at ${place.box.map((n) => n.toFixed(1)).join(" ")}` : "nothing")

/** The first thing two looks differ in, or null. In any order: a chart drawn anew may hold its axes in another one. */
export function difference(now, expected) {
  const more = now.find((one) => !expected.some((other) => same(one, other))), less = expected.find((one) => !now.some((other) => same(one, other)))
  if (more || less) return `${said(more)} instead of ${said(less)}`
  return now.length === expected.length ? null : `${now.length} things instead of ${expected.length}`
}

/** read(page) once it has come to rest; an error when it hasn't after waitMs. */
export async function settled(page, read, waitMs) {
  let now = await read(page), since = Date.now(), moved = null
  for (const until = since + waitMs; Date.now() - since < REST_MS;) {
    if (Date.now() > until) throw new Error(`the page doesn't come to rest: ${moved}`)
    await sleep(POLL_MS)
    const next = await read(page), found = difference(next, now)
    if (found) [now, since, moved] = [next, Date.now(), found]
  }
  return now
}

/** Waits until read(page) is as expected: null, or the first thing that still differs after waitMs. */
export async function differs(page, read, expected, waitMs) {
  let found = difference(await read(page), expected)
  for (const until = Date.now() + waitMs; found && Date.now() < until; found = difference(await read(page), expected)) await sleep(POLL_MS)
  return found
}

/** Once the pages' own fonts, this many, are in. By their load(), not their status: when a stylesheet is added to a page
 *  that has an adopted one, WebKit sets a loaded face that no text uses back to "unloaded". */
export const fontsIn = (page, count, waitMs) => page.waitForFunction((count) => {
  const own = [...document.fonts].filter((face) => /AgentCake /.test(face.family))
  return Promise.all(own.map((face) => face.load())).then(() => own.length === count)
}, count, { timeout: waitMs })

/** One press on the middle of what the locator finds, as a person does it, once it keeps its place and nothing lies over
 *  it; whether the press reached it. Not locator.click(): in WebKit on Windows, which is there for tests alone, one
 *  in some hundred of its clicks stays in its own checks for seconds, or is taken as if the page hadn't been scrolled to
 *  the element yet. */
async function pressOnce(page, locator, waitMs) {
  let last = null
  for (const until = Date.now() + waitMs; Date.now() < until; await sleep(POLL_MS)) {
    const at = await locator.evaluate((el) => {
      const clear = () => {
        const box = el.getBoundingClientRect(), at = [box.x + box.width / 2, box.y + box.height / 2]
        return el.contains(document.elementFromPoint(...at)) ? at : null
      }
      el.scrollIntoView({ block: "nearest" })
      if (!clear()) el.scrollIntoView({ block: "center" }) // from under a bar that stays at the top
      return clear()
    }, null, { timeout: waitMs })
    if (at && at.join() === last?.join()) {
      await locator.evaluate((el) => {
        window.pressReached = false
        addEventListener("pointerdown", ({ target }) => { window.pressReached = el.contains(target) }, { capture: true, once: true })
      }, null, { timeout: waitMs })
      await page.mouse.click(...at)
      return page.evaluate(() => window.pressReached)
    }
    last = at
  }
  throw new Error(`${locator} can't be pressed within ${waitMs} ms`)
}

/** Presses what the locator finds, and again when another element got the press. */
export async function press(page, locator, waitMs) {
  for (const until = Date.now() + waitMs; Date.now() < until;) if (await pressOnce(page, locator, waitMs)) return
  throw new Error(`no press reached ${locator} within ${waitMs} ms`)
}

/** Opens a menu and presses the option in it. A press that another element got closes the menu: then both again. */
export async function pick(page, menu, option, waitMs) {
  for (const until = Date.now() + waitMs; Date.now() < until; await option.waitFor({ state: "detached", timeout: waitMs })) {
    await press(page, menu, waitMs)
    await option.waitFor({ timeout: waitMs })
    if (await pressOnce(page, option, waitMs)) return
  }
  throw new Error(`no press reached ${option} within ${waitMs} ms`)
}

/** Picks the metric on the charts' cards, by their titles. The pointer then leaves the page, as a chart under it shows
 *  its hover line. */
export async function pickMetric(page, cards, metric, waitMs) {
  for (const card of cards) {
    const menu = page.getByRole("combobox", { name: `${card}: Metric` })
    await pick(page, menu, page.getByRole("option", { name: metric, exact: true }), waitMs)
    await menu.filter({ hasText: metric }).waitFor({ timeout: waitMs })
  }
  await page.mouse.move(0, 0)
}
