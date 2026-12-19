// Runs cake.js's sending (agentcake/static/src/transport.js, and parked.js, what it keeps) alone in Node against a fetch
// that answers when told to, and prints what it sent and kept as JSON for tests/browser/test_uploads_logic.py.
//   node tests/browser/uploads_logic.mjs [<another folder with the two parts>]
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { gunzipSync } from 'node:zlib'

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..')
const CFG = JSON.parse(readFileSync(path.join(repo, 'agentcake', 'data', 'cakejs.json'), 'utf8')).script
const ZIP_WAITS = 500 // 5 s: zipping takes milliseconds
const FOLDER = process.argv[2] || path.join(repo, 'agentcake', 'static', 'src')
const SOURCES = ['parked.js', 'transport.js'].map((part) => readFileSync(path.join(FOLDER, part), 'utf8'))
const KEEPALIVE_BYTES = 65536 // what the Fetch spec gives a page for uploads that outlive it
// navigator.vendor in each engine (the HTML standard's "navigator compatibility mode")
const VENDORS = { WebKit: 'Apple Computer, Inc.', Blink: 'Google Inc.', Gecko: '' }

/** A page with the sending part alone: push(bytes) makes one record of about that size and sends it as one batch,
 * tick() is the next of the part's own timer, idle() the task after the page's load that sends what earlier pages of
 * the tab kept (kept: their sessionStorage; full: nothing more goes into it). hide() and leave() are what the page does
 * when it is hidden and left; cut() is what Chrome and Firefox do before that: they end each upload that has no
 * keepalive. A page with gzip zips its batches: zipped() waits until one went. wait(n) lets the time pass for which the
 * first n uploads that borrowed may do so (all without n). others: the bytes of the browser's that the website's own
 * uploads hold. */
function makePage({ kept = new Map(), full = false, gzip = false, engine = 'WebKit', others = 0 } = {}) {
  const open = [] // uploads without an answer yet, oldest first
  const sent = []
  const waiting = new Map() // the timers of the uploads that borrowed
  let tick = null
  let clock = Date.now()
  const C = {
    off: false,
    now: () => clock,
    fault: () => undefined,
    session: { admit: () => true },
    token: { pending: () => null, accepted: () => undefined },
    onStop: () => undefined,
    store: {
      get: (key) => (kept.has(key) ? kept.get(key) : null),
      set: (key, value) => { if (!full) kept.set(key, value); return !full },
      remove: (key) => kept.delete(key)
    }
  }
  const parked = () => JSON.parse(kept.get(CFG.storage.pending) || '[]').length
  const fetch = (url, init) => new Promise((resolve, reject) => {
    const zipped = url.endsWith(CFG.gzip_query)
    const { seq, dr } = JSON.parse(zipped ? gunzipSync(init.body) : new TextDecoder().decode(init.body))
    const upload = { size: init.body.byteLength, keepalive: init.keepalive, zipped, parked: parked(), seq, status: null,
      lost: dr ? dr.b : 0 }
    const held = sent.reduce((sum, one) => sum + (one.keepalive && one.status === null ? one.size : 0), others)
    sent.push(upload)
    if (init.keepalive && held + upload.size > KEEPALIVE_BYTES) {
      upload.status = 'refused'
      return reject(new TypeError('Failed to fetch'))
    }
    init.signal?.addEventListener('abort', () => {
      if (!open.includes(answered)) return
      open.splice(open.indexOf(answered), 1)
      upload.status = 'cancelled'
      reject(init.signal.reason)
    })
    const answered = (answer) => {
      const status = typeof answer === 'function' ? answer(upload.seq) : answer
      upload.status = status
      resolve({ ok: status < 300, status })
    }
    answered.fail = (how) => { upload.status = how; reject(new TypeError('Failed to fetch')) }
    answered.keepalive = init.keepalive
    return open.push(answered)
  })
  const timer = (next, ms) => {
    if (ms === CFG.batch.keepalive_borrow_ms) return waiting.set(waiting.size + 1, next).size
    if (ms) tick = next
    return 0
  }
  const page = { window: gzip ? { AbortController, CompressionStream } : { AbortController },
    navigator: { vendor: VENDORS[engine] },
    location: { origin: 'https://shop.example', pathname: '/', search: '' },
    setTimeout: timer, clearTimeout: (id) => waiting.has(id) && waiting.set(id, null), fetch }
  // eslint-disable-next-line no-new-func
  for (const source of SOURCES) new Function('C', 'CFG', ...Object.keys(page), source)(C, CFG, ...Object.values(page))
  C.transport.start('https://cake.example/collect', { v: 1, pv: 'pv1' })
  return {
    sent,
    parked,
    record: (bytes) => C.push('x', { fill: 'x'.repeat(bytes) }),
    push: (bytes) => { C.push('x', { fill: 'x'.repeat(bytes) }); C.flush('timer') },
    tick: () => tick(),
    idle: () => C.transport.resendParked(),
    stop: () => { C.off = true; C.transport.discard() },
    hide: (bytes) => { C.push('x', { fill: 'x'.repeat(bytes) }); C.flush('exit', false) },
    leave: (bytes) => { C.push('x', { fill: 'x'.repeat(bytes) }); C.flush('exit', true) },
    later: (ms) => { clock += ms },
    wait: async (count) => {
      for (const [id, next] of [...waiting].slice(0, count)) { waiting.set(id, null); next?.() }
      await new Promise(setImmediate)
    },
    zipped: async () => {
      for (let i = 0; i < ZIP_WAITS && !sent.some((upload) => upload.zipped); i++) await pause(10)
    },
    cut: async () => {
      open.filter((one) => !one.keepalive).forEach((one) => { open.splice(open.indexOf(one), 1); one.fail('cut') })
      await new Promise(setImmediate)
    },
    fail: async (count) => {
      open.splice(0, count).forEach((one) => one.fail('failed'))
      await new Promise(setImmediate)
    },
    answer: async (count, status = 204) => {
      open.splice(0, count).forEach((done) => done(status))
      await new Promise(setImmediate)
    }
  }
}

const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
const cases = {}
const taken = (p) => p.sent.filter((upload) => upload.status === 204).map((upload) => upload.seq)

{ // cake takes ten uploads and answers none, then the visitor leaves the page
  const p = makePage()
  for (let i = 0; i < 10; i++) p.push(8000)
  const open = p.sent.slice()
  p.leave(8000)
  cases.no_answer = { open, exit: p.sent.slice(open.length), parked: p.parked() }
}

{ // a big upload, as a page's snapshot often is, and then small ones; nothing is answered
  const p = makePage()
  p.push(50000)
  p.push(1000)
  cases.big_first = { open: p.sent.slice(), parked: p.parked() }
}

{ // every upload is answered before the next one goes
  const p = makePage()
  for (const size of [50000, 8000, 45000, 8000]) {
    p.push(size)
    await p.answer(1)
  }
  cases.answered = { open: p.sent.slice(), parked: p.parked() }
}

{ // the page is hidden while a big upload is on its way, and cake answers nothing: the visitor may come back
  const p = makePage()
  p.push(40000)
  p.hide(1000)
  p.hide(40000)
  const there = p.sent.slice(), parked = p.parked()
  p.leave(1000)
  cases.hidden = { there, parked, left: p.sent.slice(there.length) }
}

{ // two are on their way; once the first is answered there is room again
  const p = makePage()
  p.push(20000)
  p.push(12000)
  p.push(12000)
  await p.answer(1)
  p.push(12000)
  cases.room_again = { open: p.sent.slice(), parked: p.parked() }
}

// the visitor leaves while one upload is on its way with keepalive and one without, which the browser ends at once or
// after the page heard of it: the second goes once more
for (const [name, first, second, cut] of [['left_with_a_big_one', 4000, 40000, true],
  ['left_with_one_too_many', 5000, 30000, true], ['left_before_it_is_cut', 4000, 40000, false]]) {
  const p = makePage()
  p.push(first)
  p.push(second)
  const open = p.sent.slice()
  if (cut) await p.cut()
  p.leave(1000)
  const exit = p.sent.slice(open.length)
  p.leave(1000) // the event after the first
  const again = p.sent.slice(open.length + exit.length)
  await p.answer(p.sent.length)
  cases[name] = { open, exit, again, parked: p.parked() }
}

{ // the browser keeps nothing for the page: a batch is lost only when cake doesn't take it either
  const p = makePage({ full: true })
  for (const status of [204, 502, 204]) {
    p.push(50000)
    await p.answer(1, status)
  }
  cases.nothing_kept = { lost: p.sent.map((upload) => upload.lost) }
}

{ // and the visitor leaves while one is on its way, which the browser ends, or with one that is too big to go then
  const p = makePage({ full: true })
  p.push(40000)
  await p.cut()
  p.leave(1000)
  const cut = p.sent.slice(1)
  const q = makePage({ full: true })
  q.record(300000)
  q.leave(1000)
  q.leave(1000) // the event after the first
  cases.left_and_nothing_kept = { cut, too_big: q.sent }
}

{ // and AgentCake can't be reached, for five intervals with a big upload each: the page holds on to the last
  const p = makePage({ full: true })
  for (let i = 0; i < 5; i++) {
    p.record(40000)
    p.tick()
    await p.cut()
    p.later(CFG.batch.interval_max_ms)
  }
  const open = p.sent.length
  p.leave(1000)
  cases.unreachable = { exit: p.sent.slice(open) }
}

{ // the page is hidden, or left, while a batch is being zipped; and it is hidden with a big one that isn't yet
  const p = makePage({ gzip: true })
  p.push(400000)
  p.hide(1000)
  const hidden = { at_once: p.sent.slice(), parked: p.parked() }
  await p.zipped()
  hidden.then = p.sent.slice(hidden.at_once.length)
  const q = makePage({ gzip: true })
  q.push(20000)
  q.leave(1000)
  await pause(50)
  const r = makePage({ gzip: true })
  r.hide(40000)
  const big = { at_once: r.sent.slice(), parked: r.parked() }
  await r.zipped()
  big.then = r.sent.slice()
  cases.while_zipping = { hidden, left: q.sent, big }
}

{ // answered before the visitor leaves: nothing goes twice
  const p = makePage()
  p.push(40000)
  p.push(40000)
  await p.answer(1, 204)
  await p.answer(1, 502)
  const open = p.sent.length
  p.leave(1000)
  cases.left_after_the_answers = { exit: p.sent.slice(open), parked: p.parked() }
}

/** Runs ticks, each with the bytes of its new records (0: none) and the answer to what it sends; then: what goes as
 * that answer comes, which gets the same. */
async function run(p, ticks) {
  const seen = []
  for (const [bytes, answer] of ticks) {
    const before = p.sent.length
    if (bytes) p.record(bytes)
    p.tick()
    const uploads = p.sent.slice(before)
    await p.answer(uploads.length, answer)
    const then = p.sent.slice(before + uploads.length)
    await p.answer(then.length, answer)
    seen.push({ seqs: uploads.map((upload) => upload.seq), then: then.map((upload) => upload.seq), parked: p.parked() })
  }
  return seen
}

{ // cake answers 502 for eight ticks with new records and ten without, then takes uploads again
  const p = makePage()
  const busy = await run(p, Array(8).fill([5000, 502]))
  const quiet = await run(p, Array(10).fill([0, 502]))
  const back = await run(p, Array(3).fill([0, 204]))
  cases.failing = { busy, quiet, back, taken: taken(p) }
}

{ // cake takes every upload but one, the oldest kept, on a page where nothing happens any more
  const p = makePage()
  await run(p, Array(4).fill([5000, 502]))
  const quiet = await run(p, Array(4).fill([0, (seq) => (seq === 0 ? 500 : 204)]))
  cases.one_never_taken = { quiet, taken: taken(p) }
}

{ // the tab's next page, while cake is still stopped, and then once it takes uploads again
  const kept = new Map()
  await run(makePage({ kept }), Array(6).fill([5000, 502]))
  const p = makePage({ kept })
  p.idle()
  const idle = p.sent.length
  await p.answer(idle, 502)
  const ticks = await run(p, [[0, 502], [0, 204], [0, 204]])
  cases.next_page = { idle, ticks, taken: taken(p) }
}

// a big upload takes more than the half where the engine gives a cancelled upload's bytes back, and so do small ones next
// to it; nothing is answered in time. Then one is
for (const engine of ['Blink', 'Gecko', 'WebKit']) {
  const p = makePage({ engine })
  for (const size of [1000, 50000, 3000, 9000]) p.push(size)
  const open = p.sent.slice(), parked = p.parked()
  await p.wait()
  const again = p.sent.slice(open.length), kept = p.parked()
  p.push(50000)
  await p.answer(1)
  p.push(40000)
  cases[`borrows_in_${engine}`] = { open, parked, again, kept, after: p.sent.slice(open.length + again.length) }
}

{ // each one that borrows is answered in time, the second after the time of the first
  const p = makePage({ engine: 'Blink' })
  p.push(50000)
  await p.answer(1)
  p.push(45000)
  await p.wait(1)
  await p.answer(1)
  await p.wait()
  cases.borrowed_and_answered = { sent: p.sent, parked: p.parked() }
}

{ // two that borrowed can't reach cake
  const p = makePage({ engine: 'Blink' })
  for (const size of [50000, 3000]) p.push(size)
  await p.fail(2)
  cases.borrowed_and_failed = { sent: p.sent.slice(), parked: p.parked() }
}

{ // the page is only hidden while the half is on its way, and once more while another batch is being zipped
  const p = makePage({ engine: 'Blink', gzip: true })
  p.hide(30000)
  p.hide(3000)
  p.push(5000)
  p.hide(1000)
  cases.hidden_while_it_borrows = { sent: p.sent.slice(), parked: p.parked() }
}

// and with a big batch, which is made as the page is hidden, or is being zipped then
for (const [name, before, as] of [['made', 0, 40000], ['being_zipped', 40000, 1000]]) {
  const p = makePage({ engine: 'Blink', gzip: true })
  if (before) p.push(before)
  p.hide(as)
  const at_once = p.sent.slice(), parked = p.parked()
  await p.zipped()
  cases[`hidden_with_a_big_one_${name}`] = { at_once, parked, then: p.sent.slice(at_once.length) }
}

{ // the website's own uploads leave no room for it
  const p = makePage({ engine: 'Blink', others: 20000 })
  p.push(50000)
  await p.answer(0)
  p.push(40000)
  cases.no_room_to_borrow = { sent: p.sent, parked: p.parked() }
}

{ // the page is left while one that borrows is on its way, or after it was cancelled
  const left = async (wait) => {
    const p = makePage({ engine: 'Blink' })
    p.push(50000)
    if (wait) await p.wait()
    const before = p.sent.length
    p.leave(1000)
    return { exit: p.sent.slice(before), parked: p.parked() }
  }
  cases.left_while_it_borrows = { before: await left(false), after: await left(true) }
}

{ // the visitor says no in that time
  const p = makePage({ engine: 'Blink' })
  p.push(50000)
  p.stop()
  await p.wait()
  cases.stopped_while_it_borrows = { sent: p.sent.length, parked: p.parked() }
}

{ // a page of a tab whose last page had an upload that cake didn't take
  const kept = new Map()
  await run(makePage({ kept, engine: 'Blink' }), [[5000, 502]])
  const p = makePage({ kept, engine: 'Blink' })
  p.push(50000)
  cases.borrows_on_the_next_page = { sent: p.sent.slice() }
}

console.log(JSON.stringify({ batch: CFG.batch, cases }))
