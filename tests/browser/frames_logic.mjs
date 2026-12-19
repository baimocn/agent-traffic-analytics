// Runs cake.js's frame checks (agentcake/static/src/automation.js) on their own in Node, on a page whose history counts
// writes and whose errors keep their stacks as each browser engine's do; prints what happened as JSON for
// tests/browser/test_frames_logic.py. As measured on 2026-12-18 (Playwright 1.64.1's WebKit 27.2, Firefox 157 and
// Chromium 149; Google Chrome and Edge 159):
//   WebKit    a page and its frames share 100 writes in 10 s; one more throws a SecurityError
//   Blink     each frame has 200 writes in 10 s of its own; one more does nothing, without an error. Its V8 asks
//             Error.prepareStackTrace for an error's stack and writes a built-in function's source on one line; the
//             other two do neither
//   Gecko     as Blink, each frame has 200 writes in 10 s of its own; one more does nothing but a line in the console
//   node tests/browser/frames_logic.mjs
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import vm from 'node:vm'

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..')
const CFG = JSON.parse(readFileSync(path.join(repo, 'agentcake', 'data', 'cakejs.json'), 'utf8')).script
const SOURCE = readFileSync(path.join(repo, 'agentcake', 'static', 'src', 'automation.js'), 'utf8')
const SHARED = 100, OWN = 200
const MAC = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit'
const IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 26_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko)'
const ANDROID = 'Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36'
const CHROME = `${MAC}/537.36 (KHTML, like Gecko) Chrome/149.0.0.0 Safari/537.36`
const BROWSERS = {
  'Safari on an iPhone': ['webkit', `${IPHONE} Version/26.0 Mobile/15E148 Safari/604.1`],
  'Chrome on an iPhone': ['webkit', `${IPHONE} CriOS/149.0.7827.55 Mobile/15E148 Safari/604.1`],
  'Safari on a Mac': ['webkit', `${MAC}/605.1.15 (KHTML, like Gecko) Version/26.0 Safari/605.1.15`],
  'Safari that says it is Chrome': ['webkit', CHROME],
  'a Safari to come that asks Error.prepareStackTrace': ['webkit asks', CHROME],
  'a Safari to come that writes functions as V8 does': ['webkit one line', CHROME],
  Firefox: ['gecko', 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10.15; rv:157.0) Gecko/20100101 Firefox/157.0'],
  Chrome: ['blink', CHROME],
  'Chrome on Android': ['blink', `${ANDROID} (KHTML, like Gecko) Chrome/149.0.0.0 Mobile Safari/537.36`],
  Edge: ['blink', `${CHROME} Edg/149.0.0.0`],
  'Chrome whose Error.prepareStackTrace a script has locked': ['locked blink', CHROME],
  'Chrome that says it is Safari on an iPhone': ['blink', `${IPHONE} Version/26.0 Mobile/15E148 Safari/604.1`],
  'Chrome without its limit, as Playwright starts it': ['unlimited blink', CHROME.replace('Chrome', 'HeadlessChrome')]
}

/** Error and eval in a new window of the engine `kind`: V8's own for Blink, and for the others an Error whose stack is a
 * plain text that nothing is asked for and an eval whose source has line breaks. */
function realm(kind) {
  const v8 = vm.runInNewContext('({ Error, eval })')
  if (kind === 'locked blink') Object.defineProperty(v8.Error, 'prepareStackTrace', { writable: false })
  const other = { Error: class Error { stack = '@' }, eval: { toString: () => 'function eval() {\n    [native code]\n}' } }
  return { Error: kind.endsWith('blink') || kind.endsWith('asks') ? v8.Error : other.Error,
    eval: kind.endsWith('blink') || kind.endsWith('one line') ? v8.eval : other.eval }
}

/** A window's history in the browser `kind`; `page` counts the writes of the page and its frames together. */
function fakeHistory(kind, page) {
  const history = { writes: 0, state: null }
  history.pushState = history.replaceState = (state) => {
    if (kind.startsWith('webkit') && page.writes >= SHARED) {
      throw Object.assign(new Error('more than 100 times per 10 seconds'), { name: 'SecurityError' })
    }
    history.writes++
    page.writes++
    if (!['blink', 'locked blink', 'gecko'].includes(kind) || history.writes <= OWN) history.state = state
  }
  return history
}

/** The frame checks in the browser `kind` with this user agent: their record, the writes in their frame, and what came
 * of the page's own route change right after them. */
async function run(kind, userAgent) {
  const page = { writes: 0 }, own = fakeHistory(kind, page), frames = []
  const body = { appendChild: (frame) => {
    frame.contentWindow = { Navigator: function () {}, ...realm(kind), history: fakeHistory(kind, page) }
  } }
  const document = { body, createElement: () => {
    const frame = { style: {}, setAttribute: () => undefined, remove: () => { frame.removed = true } }
    frames.push(frame)
    return frame
  } }
  const C = { now: () => 1, round: Math.round, later: (fn) => setImmediate(fn), push: () => undefined }
  const window = { Navigator: function () {} }
  const globals = { C, CFG, document, window, navigator: { userAgent }, performance: { now: () => 0 } }
  new Function(...Object.keys(globals), SOURCE)(...Object.values(globals)) // eslint-disable-line no-new-func
  const record = await new Promise((done) => C.automation.frameChecks(done))
  let route = 'changed'
  try { own.pushState({ route: 1 }) } catch (e) { route = e.name }
  if (route === 'changed' && !own.state) route = 'ignored'
  return { record, route, writes: frames.reduce((sum, frame) => sum + frame.contentWindow.history.writes, 0),
    frames: frames.length, left: frames.filter((frame) => !frame.removed).length }
}

const report = {}
for (const [name, [kind, userAgent]] of Object.entries(BROWSERS)) report[name] = await run(kind, userAgent)
process.stdout.write(JSON.stringify(report))
