// own_site.mjs — what a website does itself goes on while cake.js is on its pages. Six walks in each browser:
//   routes   a page changes its address itself (history.pushState, as the router of a single-page app does on a click)
//            every TRY_MS, from its load event until TRIES_AFTER tries after cake.js's batch "probes", the end of its
//            start-up, which the frame checks come before (automation.js);
//   uploads  AgentCake takes cake.js's uploads and doesn't answer (a server that hangs, or that a firewall cuts off),
//            the page changes all the time, and once cake.js has made HELD_BYTES of uploads the page sends one of its
//            own that outlives it (OWN_BYTES, fetch with keepalive, which Firefox counts too; it lets every beacon
//            pass). The browser gives all scripts of a page 65,536 bytes for such uploads together;
//   big      the same AgentCake, and a page whose snapshot alone takes most of those bytes, for as long as cake.js lets
//            it: the page sends its own upload then, and once more after it was hidden;
//   left     a slow AgentCake: the visitor leaves while that snapshot is on its way. It must arrive all the same, and so
//            must what the page records last, when the browser says that it is hidden;
//   late     AgentCake itself, which takes each upload at once, but its answer comes ANSWER_MS later. By then cake.js has
//            cancelled a big snapshot that borrowed the website's bytes and sent it again: AgentCake gets it twice, and
//            the replay must hold everything once;
//   policy   the website has a Content-Security-Policy, --policy with AgentCake's address in place of EXAMPLE, and then
//            one that allows its own files only: what the browser blocks with each, and whether cake.js gets to "probes".
// Prints one JSON line per walk and browser.
//   node tests/browser/own_site.mjs --policy <policy> [--browsers chromium,webkit,firefox]
//     [--walks routes,uploads,big,left,late,policy]
//
// tests/browser/test_own_site.py runs it from the test suite. The browsers are revisit_kit.mjs's: Chromium as
// chromium.mjs finds it, WebKit and Firefox from Playwright's own cache; one that isn't installed is named.
import { createServer, request as send } from "node:http"
import path from "node:path"
import { createRequire } from "node:module"
import { fileURLToPath } from "node:url"
import { argument, batchOf, openContext, pause, startCake, versionOf } from "./revisit_kit.mjs"

const { startSite } = createRequire(import.meta.url)(
  path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "..", "edge", "node", "scripts", "test-site.js"))
const LOOPBACK = "127.0.0.1"
const TRY_MS = 200 // 50 in 10 s, half of what Safari allows a page
const TRIES_AFTER = 5
const START_UP_TIMEOUT_MS = 60000
const TAKEN_TIMEOUT_MS = 15000
const HELD_BYTES = 100000 // more than a browser's 65,536
const HALF_BYTES = 32768
const SLOW_MS = 1500
const ANSWER_MS = 8000 // cake.js waits 3 s (cakejs.json keepalive_borrow_ms)
const QUIET_MS = 1000
const FULL_SNAPSHOT = 2 // rrweb's event type
const HIDDEN = "visibility" // the type of cake.js's record about it
const OWN_BYTES = 20000
const CHANGE_MS = 100
const CHANGE_CHARS = 1500
const FEW_CHARS = 300 // what they come to in 2 s fits beside a big snapshot
const BIG_CHARS = 75000 // about 50,000 bytes once gzipped
const EXAMPLE = "https://cake.example.com" // AgentCake's address in the documentation
const OWN_FILES = "default-src 'self'"

/** In the page, before its own code: from its load event on, tries a route of its own every `ms`. */
function tryRoutes(ms) {
  const tried = (window.ownRoutes = { changed: 0, failed: [] })
  const next = () => {
    const route = `/route-${tried.changed + tried.failed.length}`
    let why = null
    try { history.pushState({ route }, "", route) } catch (error) { why = String(error) }
    if (!why && location.pathname !== route) why = "ignored"
    if (why) tried.failed.push(why)
    else tried.changed++
    setTimeout(next, ms)
  }
  addEventListener("load", next)
}

/** In the page, before its own code: notes every upload fetch is given (held: the bytes of those that outlive the page
 * and weren't cancelled; cancelled: how many were; own: fetch itself, for the page's) and, with `ms`, changes the page from the first on all the
 * time with text that gzip hardly shrinks. */
function changeAndWatch([ms, chars]) {
  const send = window.fetch
  const uploads = (window.cakeUploads = { made: 0, biggest: 0, held: 0, cancelled: 0, own: (url, init) => send(url, init) })
  window.fetch = (url, init) => {
    const size = init?.body?.byteLength || 0
    if (ms && size && !uploads.made) change()
    uploads.made += size
    uploads.biggest = Math.max(uploads.biggest, size)
    if (init?.keepalive) {
      uploads.held += size
      init.signal?.addEventListener("abort", () => { uploads.held -= size; uploads.cancelled++ })
    }
    return send(url, init)
  }
  function change() {
    const line = document.createElement("p")
    while (line.textContent.length < chars) line.textContent += Math.random().toString(36).slice(2)
    document.body.append(line)
    setTimeout(change, ms)
  }
}

/** In the page, before its own code: text of `chars` characters that gzip hardly shrinks, there before cake.js runs. */
function fill(chars) {
  document.addEventListener("readystatechange", () => {
    if (document.readyState !== "interactive") return
    let text = ""
    while (text.length < chars) text += Math.random().toString(36).slice(2) + " "
    document.body.append(text)
  })
}

/** Resolves to whether cake.js sends the end of its start-up, as of now. */
function startUp(page) {
  const isEnd = (request) => request.method() === "POST" && batchOf(request.postDataBuffer())?.why === "probes"
  return page.waitForRequest(isEnd, { timeout: START_UP_TIMEOUT_MS }).then(() => true, () => false)
}

async function routes(cake, page, site) {
  await page.addInitScript(tryRoutes, TRY_MS)
  const started = startUp(page)
  await page.goto(site.url)
  const started_up = await started
  await pause(TRIES_AFTER * TRY_MS)
  return { started_up, ...await page.evaluate(() => window.ownRoutes) }
}

async function uploads(cake, page, site) {
  await page.addInitScript(changeAndWatch, [CHANGE_MS, CHANGE_CHARS])
  await page.goto(site.url)
  const made = await page.waitForFunction((bytes) => window.cakeUploads.made >= bytes, HELD_BYTES,
    { timeout: START_UP_TIMEOUT_MS }).then(() => true, () => false)
  return { made, ...await ownUpload(page, OWN_BYTES) }
}

/** The page sends `bytes` of its own in an upload that outlives it, and tries again every TRY_MS when the browser refuses
 * it: how often (refused) and for how long (after_ms) that was, whether the browser took it then and the website got it,
 * and what cake.js held of the browser's bytes at that moment. */
async function ownUpload(page, bytes) {
  const arrived = page.waitForResponse((response) => response.url().endsWith("/own-upload"),
    { timeout: 2 * TAKEN_TIMEOUT_MS }).then((response) => response.request().postDataBuffer()?.length ?? null, () => null)
  const sent = await page.evaluate(async ([size, every, until]) => {
    const { own } = window.cakeUploads, start = performance.now()
    for (let refused = 0; ; refused++) {
      const held = window.cakeUploads.held, after_ms = Math.round(performance.now() - start)
      const taken = await own("/own-upload", { method: "POST", body: "x".repeat(size), keepalive: true })
        .then(() => true, () => false)
      if (taken || after_ms > until) return { taken, held, refused, after_ms }
      await new Promise((resolve) => setTimeout(resolve, every))
    }
  }, [bytes, TRY_MS, TAKEN_TIMEOUT_MS])
  return { ...sent, arrived: sent.taken ? await arrived : null }
}

/** Opens a page whose snapshot is a big upload; whether cake.js has sent it. */
async function bigPage(page, url) {
  await page.addInitScript(changeAndWatch, [])
  await page.addInitScript(fill, BIG_CHARS)
  await page.goto(url)
  return page.waitForFunction((bytes) => window.cakeUploads.biggest > bytes, HALF_BYTES,
    { timeout: START_UP_TIMEOUT_MS }).then(() => true, () => false)
}

async function big(cake, page, site) {
  const seen = await bigPage(page, site.url), open = await ownUpload(page, OWN_BYTES)
  await page.evaluate(() => { // hidden, as a tab behind another is: the visitor may come back to it
    Object.defineProperty(document, "visibilityState", { configurable: true, get: () => "hidden" })
    document.dispatchEvent(new Event("visibilitychange"))
    delete document.visibilityState
  })
  return { seen, open, hidden: await ownUpload(page, OWN_BYTES) }
}

const hasSnapshot = (batch) => batch?.e?.some((event) => event.type === FULL_SNAPSHOT)

/** Waits until done() is true, START_UP_TIMEOUT_MS at most; whether it was. */
async function until(done) {
  for (const end = Date.now() + START_UP_TIMEOUT_MS; Date.now() < end; await pause(TRY_MS)) if (await done()) return true
  return false
}

async function left(cake, page, site, server) {
  const seen = await bigPage(page, site.url)
  await page.goto("about:blank")
  const snapshot = () => server.taken.some(hasSnapshot)
  const hidden = () => server.taken.some((batch) => batch?.r?.some((record) => record.ty === HIDDEN))
  await until(() => snapshot() && hidden())
  return { seen, snapshot: snapshot(), hidden: hidden(), taken: server.taken.length, lost: server.lost }
}

async function late(cake, page, site, server) {
  await page.addInitScript(changeAndWatch, [CHANGE_MS, FEW_CHARS])
  await page.addInitScript(fill, BIG_CHARS)
  await page.goto(site.url)
  const { uploads } = server, snapshots = () => uploads.filter((upload) => hasSnapshot(upload.batch))
  const cancels = () => page.evaluate(() => window.cakeUploads.cancelled)
  // The copy comes when a connection is free again: a browser has six to a server, and each waits for an answer
  const answered = await until(async () => snapshots().length > (await cancels() ? 1 : 0)
    && snapshots().every((upload) => upload.answered))
  const cancelled = await cancels(), snapshot = snapshots().length
  await page.goto("about:blank")
  const ended = await until(() => !server.open && Date.now() - server.last > QUIET_MS)
  const batches = new Map(uploads.map(({ id, batch }) => [id, batch])), session = uploads[0].batch.s
  const kept = cake.rows("SELECT pv || ':' || seq FROM batches WHERE session_id = ?", [session]).flat()
  return { answered: answered && ended, statuses: [...new Set(uploads.map((upload) => upload.status))], cancelled, snapshot,
    batches: [...batches.keys()].sort(), kept: kept.sort(),
    recorded: [...batches.values()].flatMap((batch) => batch.e).length, replayed: await replayed(cake, session) }
}

/** How many events the dashboard's player gets of a session. */
async function replayed(cake, session) {
  const ask = async (what) => (await fetch(`${cake.base}/api/session/${session}${what}`)).json()
  const chunks = (await ask("")).replay.chunks.map((_, n) => ask(`/replay?chunk=${n}`))
  return (await Promise.all(chunks)).flatMap((chunk) => chunk.events).length
}

async function policy(cake, page, site, server, head) {
  await page.addInitScript(() => {
    window.blocked = []
    document.addEventListener("securitypolicyviolation",
      (event) => window.blocked.push(`${event.effectiveDirective} ${event.blockedURI}`))
  })
  let sent = argument("--policy").replaceAll(EXAMPLE, new URL(server.base).origin)
  const own = createServer((request, response) => response
    .writeHead(200, { "Content-Type": "text/html; charset=utf-8", "Content-Security-Policy": sent })
    .end(`<!doctype html><title>Own</title>${head}<h1>Own</h1>`))
  await new Promise((resolve) => own.listen(0, LOOPBACK, resolve))
  const url = `http://${LOOPBACK}:${own.address().port}/`, blocked = () => page.evaluate(() => window.blocked)
  const started = startUp(page)
  await page.goto(url)
  const allowed = { started_up: await started, blocked: await blocked() }
  sent = OWN_FILES
  await page.goto(url)
  await page.waitForFunction(() => window.blocked.length, null, { timeout: START_UP_TIMEOUT_MS }).catch(() => undefined)
  const refused = { blocked: (await blocked()).map((line) => line.replace(server.base, "")) }
  own.close()
  own.closeAllConnections()
  return { allowed, refused }
}

/** A stand-in for an AgentCake in trouble: it hands out cake.js and takes every upload, and answers none, or each one
 * after `answerAfterMs`. taken: what it could answer; lost: how many uploads had ended by then, with their page. */
async function standIn(cake, answerAfterMs) {
  const script = await (await fetch(`${cake.base}/cake.js`)).text(), taken = []
  const here = { taken, lost: 0 }
  const server = createServer(async (request, response) => {
    if (request.method === "GET") return response.writeHead(200, { "Content-Type": "application/javascript" }).end(script)
    const parts = []
    try {
      for await (const part of request.iterator({ destroyOnReturn: false })) parts.push(part)
    } catch {
      return here.lost++ // the upload ended with its page, or cake.js cancelled it, before all of it was here
    }
    if (!answerAfterMs) return undefined
    await pause(answerAfterMs)
    if (response.destroyed) return here.lost++
    taken.push(batchOf(Buffer.concat(parts)))
    return response.writeHead(204, { "Access-Control-Allow-Origin": "*" }).end()
  })
  return listening(server, here)
}

/** AgentCake itself, its answer to each upload held back for ANSWER_MS. uploads: those that arrived whole, each with its
 * batch, AgentCake's status, and whether that was passed on yet; open: how many wait; last: when the last one came. */
async function lateAnswers(cake) {
  const here = { uploads: [], open: 0, last: 0 }
  const server = createServer(async (request, response) => {
    here.open++
    here.last = Date.now()
    const parts = []
    try {
      for await (const part of request.iterator({ destroyOnReturn: false })) parts.push(part)
    } catch {
      return here.open-- // cut short, with its page
    }
    const body = Buffer.concat(parts), batch = batchOf(body), { host, ...headers } = request.headers
    const answer = await new Promise((resolve, reject) => {
      send(new URL(request.url, cake.base), { method: request.method, headers }, resolve).on("error", reject).end(body)
    })
    if (batch) {
      const upload = { id: `${batch.pv}:${batch.seq}`, batch, status: answer.statusCode }
      here.uploads.push(upload)
      await pause(ANSWER_MS)
      upload.answered = true
    }
    here.open--
    return answer.pipe(response.writeHead(answer.statusCode, answer.headers))
  })
  return listening(server, here)
}

async function listening(server, here) {
  await new Promise((resolve) => server.listen(0, LOOPBACK, resolve))
  return Object.assign(here, { base: `http://${LOOPBACK}:${server.address().port}`,
    close: () => new Promise((resolve) => { server.close(resolve); server.closeAllConnections() }) })
}

const WALKS = { routes, uploads, big, left, late, policy }
const itself = (cake) => ({ base: cake.base, close: async () => {} })
const SERVERS = { routes: itself, uploads: standIn, big: standIn, left: (cake) => standIn(cake, SLOW_MS), late: lateAnswers,
  policy: itself }

async function visit(cake, browser, walk) {
  const { context, close } = await openContext(browser)
  const server = await SERVERS[walk](cake)
  const head = `<script src="${server.base}/cake.js" data-site="${cake.siteKey}" defer></script>`
  const site = await startSite({ secret: cake.secret(), noStore: true, head })
  try {
    return await WALKS[walk](cake, context.pages()[0] || await context.newPage(), site, server, head)
  } finally {
    await close()
    await site.close()
    await server.close()
  }
}

const cake = await startCake()
try {
  for (const browser of argument("--browsers", "chromium,webkit,firefox").split(",")) {
    const version = await versionOf(browser).catch((error) => ({ missing: String(error.message).split("\n")[0] }))
    for (const walk of argument("--walks", "routes,uploads,big,left,late,policy").split(",")) {
      const result = version.missing ? version : { version, ...await visit(cake, browser, walk) }
      console.log(JSON.stringify({ browser, walk, ...result }))
    }
  }
} finally {
  await cake.stop()
}
