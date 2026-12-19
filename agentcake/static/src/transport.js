// AgentCake page script, part: batches, sequence numbers and sending (format: docs/collect-format.md).
//
// Every record the other parts make goes through C.push(stream, record) into this page view's buffer. The streams
// are "e" (rrweb events), "r" (raw input records) and "x" (signal records). C.flush(why) sends the buffer as one or
// more batches of at most CFG.batch.max_bytes:
//   - every interval: CFG.batch.interval_min_ms, doubled after each interval with nothing to send up to
//     interval_max_ms, and back to the minimum as soon as there is data again;
//   - as soon as the buffer holds CFG.batch.max_bytes;
//   - right after rrweb's full snapshot and after the environment snapshot, so a page left at once still arrives;
//   - when the page is hidden or left ("exit").
//
// How a batch travels: fetch with credentials omitted (no cookie goes with it, even when cake is on the site's own
// origin), as text/plain so the browser sends no CORS preflight. The Fetch spec lets a page have 64 KiB of
// keepalive bodies in flight; a batch that fits that budget goes with keepalive and survives the page being left.
// Bigger batches are gzipped first where the browser can (CompressionStream, sent with CFG.gzip_query). At exit
// nothing asynchronous can be waited for, so exit batches go as plain JSON with keepalive while the budget lasts; what
// is too big for that goes gzipped all the same when the page is only hidden, and is kept for later when it is left.
// The website's own uploads (a beacon, an error report) have the same 64 KiB, and the browser refuses them when
// cake.js's are in the way, for as long as cake takes uploads and doesn't answer: so until the page is left, cake.js's
// keep to half of it together. Where the browser gives a cancelled upload's bytes back, uploads may borrow the rest for
// CFG.batch.keepalive_borrow_ms, as a page's first snapshot often must: a script can close the whole browser as soon as
// the page has loaded, and what begins to go only then comes too late. When one isn't answered by that time (cake hangs,
// or the connection is slow), all that borrowed are cancelled and go again without keepalive, and nothing on this page
// borrows any more. (Safari doesn't give the bytes back, so nothing borrows there.)
// Whatever cannot go with keepalive is first parked in sessionStorage and taken out once cake has answered; the next
// page of the visit sends whatever is still parked. When the page is left before such an upload is answered, it goes
// once more, with keepalive, while the budget lasts. So a batch can arrive twice: batches are numbered per page view
// (pv, seq) and cake keeps one copy. (A browser that ends a hidden page without pagehide, as a phone's may, ends such
// an upload with it: the copy goes if the tab comes back.)
//
// What cake doesn't take (no answer, or one of CFG.batch.retry_statuses: it is stopped, or busy) is parked too. Until
// cake takes an upload of this page again, an interval with no new records sends one parked batch, the next one each
// time, and an interval with new records none; then all of them go. All of them at each interval was 25 times a page's
// usual uploads within a minute, on the visitor's connection.

var STREAMS = ['e', 'r', 'x']
var EXIT = 'exit'
var encoder = new TextEncoder()

var buffer = emptyRecords()
var bufferChars = 0
var accepted = { e: 0, r: 0, x: 0 }
var dropped = { e: 0, r: 0, x: 0, b: 0 }
var header = null
var endpoint = null
var batchUrl = null
var seq = 0
var interval = CFG.batch.interval_min_ms
var timer = null
var sizeFlushQueued = false
var keepaliveInFlight = 0
var tokenInFlight = false
var taking = false // whether cake took the last upload of this page that came back, or refused it for good
var eager = false // whether the parked batches of earlier pages go as soon as cake takes one of this page
var asked = 0 // how many parked batches went one at a time: which is next
var loan = null // while uploads may take more than the half: what cancels them, together
var unanswered = {} // what went without keepalive and has had no answer, by the batch's id
var sending = {}
var compressing = {}

function emptyRecords() {
  return { e: [], r: [], x: [] }
}

function currentUrl() {
  return location.origin + location.pathname + location.search
}

/** Adds one record to the buffer. Over the per-page limit or CFG.batch.max_record_bytes it is counted, not kept; a
 * replay event while the tab is idle is dropped, and an activity record may first begin a new session (session.js). */
C.push = function (stream, record) {
  if (C.off) return
  if (C.navigation) C.navigation.check(stream === 'r' && record ? record.t : undefined)
  if (!C.session.admit(stream, record)) return
  if (accepted[stream] >= CFG.limits.records_per_page[stream]) {
    dropped[stream]++
    return
  }
  var text
  try {
    text = JSON.stringify(record)
  } catch (e) {
    dropped[stream]++
    return
  }
  if (text.length > CFG.batch.max_record_bytes) {
    dropped[stream]++
    return
  }
  accepted[stream]++
  buffer[stream].push(text)
  batchUrl = currentUrl() // the address when the last record was kept (a session batch's u)
  bufferChars += text.length + 1
  if (header && bufferChars >= CFG.batch.max_bytes && !sizeFlushQueued) {
    sizeFlushQueued = true
    C.flushSoon('size')
  }
}

/** Flushes once the code running now has finished (used from inside the recorder's callbacks). */
C.flushSoon = function (why) {
  setTimeout(function () {
    C.flush(why)
  }, 0)
}

/** Sends what is buffered; left: the page is being left, not only hidden ("exit" is both). Returns whether there was
 * anything. */
C.flush = function (why, left) {
  sizeFlushQueued = false
  if (C.off || !header) return false
  if (why !== CFG.session.flush_why) {
    if (C.navigation) C.navigation.check()
    batchUrl = currentUrl()
  }
  var exit = why === EXIT
  if (left) sendUnanswered()
  if (exit) sendCompressingPlain(left)
  var groups = takeGroups()
  if (!groups.length && C.token.pending() && !tokenInFlight) groups.push(emptyRecords())
  groups.forEach(function (records) {
    dispatch(makeBatch(records, why), exit, left)
  })
  return groups.length > 0
}

C.transport = {
  /** Starts sending to url; every batch carries fixedHeader (format version, site key, visit and page view ids). */
  start: function (url, fixedHeader) {
    endpoint = url
    header = fixedHeader
    batchUrl = currentUrl()
    if (mayBorrow()) loan = new AbortController()
    C.onStop(function () {
      clearTimeout(timer)
    })
    timer = setTimeout(tick, interval)
  },
  /** From now on batches carry these session ids, { s, bs, w } (a new session began on this page: session.js). */
  session: function (ids) {
    Object.assign(header, ids)
  },
  /** From now on batches carry this visitor id and no identify hash (window.cake.reset(): identify.js; another tab's
   * reset() followed: session.js). */
  visitor: function (id) {
    header.vid = id
    delete header.idh
  },
  /** From now on batches carry this identify hash (window.cake.identify(): identify.js; another tab's identify()
   * followed: session.js). */
  identity: function (hash) {
    header.idh = hash
  },
  /** Sends again what earlier pages of the visit (or this one) parked, as sendParked says (an idle task after load).
   * When that is one to ask whether cake takes uploads, the others wait for its answer only, not for the next interval:
   * this page may be a short one. */
  resendParked: function () {
    sendParked(false)
    eager = !taking
  },
  /** Forgets everything not sent yet, here and parked (the visitor said no). */
  discard: function () {
    buffer = emptyRecords()
    bufferChars = 0
    compressing = {}
    unanswered = {}
    C.parked.clear()
  }
}

function tick() {
  forgetFailed()
  var sent = C.flush('timer')
  sendParked(sent)
  interval = sent
    ? CFG.batch.interval_min_ms
    : Math.min(interval * CFG.batch.interval_growth, CFG.batch.interval_max_ms)
  if (!C.off) timer = setTimeout(tick, interval)
}

// The buffer cut into groups of at most CFG.batch.max_bytes; one record bigger than that goes alone.
function takeGroups() {
  var groups = []
  var current = emptyRecords()
  var chars = 0
  STREAMS.forEach(function (stream) {
    buffer[stream].forEach(function (text) {
      if (chars && chars + text.length > CFG.batch.max_bytes) {
        groups.push(current)
        current = emptyRecords()
        chars = 0
      }
      current[stream].push(text)
      chars += text.length + 1
    })
  })
  if (chars) groups.push(current)
  buffer = emptyRecords()
  bufferChars = 0
  return groups
}

function makeBatch(records, why) {
  var head = {}
  Object.keys(header).forEach(function (key) {
    head[key] = header[key]
  })
  head.seq = seq++
  head.t = C.navigation ? Math.max(C.now(), C.navigation.last()) : C.now()
  head.u = why === CFG.session.flush_why && batchUrl ? batchUrl : currentUrl()
  head.why = why
  var token = C.token.pending()
  if (token) head.st = token
  if (dropped.e || dropped.r || dropped.x || dropped.b) {
    head.dr = { e: dropped.e, r: dropped.r, x: dropped.x, b: dropped.b }
  }
  // The records are already JSON (made once, when pushed): splice them into the header object.
  var body = JSON.stringify(head).slice(0, -1)
  STREAMS.forEach(function (stream) {
    body += ',"' + stream + '":[' + records[stream].join(',') + ']'
  })
  return { id: header.pv + ':' + head.seq, body: body + '}', token: token, parked: false }
}

// Whether an upload of that size can go with keepalive now: false, true, or the loan when it must borrow.
function mayOutlive(size, left) {
  if (size <= (left ? CFG.batch.keepalive_max_bytes : CFG.batch.keepalive_open_bytes) - keepaliveInFlight) return true
  return loan && size <= CFG.batch.keepalive_max_bytes - keepaliveInFlight ? loan : false
}

// navigator.vendor names the engine (the HTML standard's "navigator compatibility mode"), whatever the browser's name.
// A copy left by the tab's last page means that cake may not be answering now.
function mayBorrow() {
  var engine = CFG.batch.keepalive_borrow_vendors.indexOf(navigator.vendor) >= 0
  return engine && Boolean(window.AbortController) && !C.parked.items().length
}

// Whether a batch can go plain, as mayOutlive says, when the page is hidden or left. A big one of a page that is only
// hidden is zipped first: a slow connection may not carry it plain in the time for which it may borrow.
function mayGoPlain(size, left) {
  return (left || size <= CFG.batch.keepalive_open_bytes) && mayOutlive(size, left)
}

function dispatch(batch, exit, left) {
  var bytes = encoder.encode(batch.body)
  var keepalive = exit && mayGoPlain(bytes.length, left)
  if (keepalive) post(batch, bytes, false, keepalive)
  else if (left) keep(batch) // any other upload would end with the page
  else if (window.CompressionStream && bytes.length >= CFG.batch.compress_min_bytes) {
    if (exit) C.parked.add(batch)
    gzipThenPost(batch, bytes)
  } else postKeepingCopy(batch, bytes, false)
}

function gzipThenPost(batch, bytes) {
  compressing[batch.id] = batch
  var zipped = new Blob([bytes]).stream().pipeThrough(new CompressionStream('gzip'))
  // compressing no longer holds the batch when the page was left meanwhile (it went plain) or the visitor said no
  // (window.cake.stop() dropped it): then it does not go, zipped or not.
  new Response(zipped).arrayBuffer().then(
    function (buf) {
      if (compressing[batch.id] !== batch) return
      delete compressing[batch.id]
      postKeepingCopy(batch, new Uint8Array(buf), true)
    },
    function (e) {
      if (compressing[batch.id] !== batch) return
      delete compressing[batch.id]
      C.fault('gzip', e)
      postKeepingCopy(batch, bytes, false)
    }
  )
}

// At exit a gzip still being made cannot be waited for: those batches go plain. One that is too big for that is kept,
// and goes gzipped if the page is still there then.
function sendCompressingPlain(left) {
  Object.keys(compressing).forEach(function (id) {
    var batch = compressing[id]
    var bytes = encoder.encode(batch.body)
    var keepalive = mayGoPlain(bytes.length, left)
    if (keepalive) {
      delete compressing[id]
      post(batch, bytes, false, keepalive)
    } else if (left) keep(batch)
    else C.parked.add(batch)
  })
}

// What is on its way without keepalive ends with the page (in Chrome and Firefox before the page hears it is left).
function sendUnanswered() {
  Object.keys(unanswered).forEach(function (id) {
    var upload = unanswered[id]
    if (mayOutlive(upload.payload.byteLength, true)) post(upload.batch, upload.payload, upload.gzipped, true)
    else keep(upload.batch)
  })
}

// An upload without keepalive that failed may have ended with the page, so it stays in unanswered for a while. Then the
// page is still there, and it was the connection: the parked copy goes again in its turn, or the batch is lost.
function forgetFailed() {
  Object.keys(unanswered).forEach(function (id) {
    var upload = unanswered[id]
    if (!upload.failed || C.now() - upload.failed < CFG.batch.interval_max_ms) return
    delete unanswered[id]
    keep(upload.batch)
  })
}

// A batch too big for keepalive dies with the page if the page is left before cake answers: park a copy first.
function postKeepingCopy(batch, payload, gzipped) {
  var keepalive = mayOutlive(payload.byteLength, false)
  if (!keepalive) C.parked.add(batch)
  post(batch, payload, gzipped, keepalive)
}

// The batch does not go now: a copy is kept for later, or it is lost, and counted, once. After the visitor said no it
// is dropped, not kept for a later start().
function keep(batch) {
  if (C.off || C.parked.add(batch) || batch.lost) return
  batch.lost = true
  dropped.b++
}

// keepalive: as mayOutlive says.
function post(batch, payload, gzipped, keepalive) {
  var size = payload.byteLength
  var borrowed = keepalive !== true && keepalive
  var due = borrowed && setTimeout(function () {
    borrowed.abort()
  }, CFG.batch.keepalive_borrow_ms)
  delete unanswered[batch.id]
  if (keepalive) keepaliveInFlight += size
  else unanswered[batch.id] = { batch: batch, payload: payload, gzipped: gzipped }
  if (batch.token) tokenInFlight = true
  sending[batch.id] = true
  var settled = function () {
    clearTimeout(due)
    if (keepalive) keepaliveInFlight -= size
    if (batch.token) tokenInFlight = false
    delete sending[batch.id]
  }
  fetch(endpoint + (gzipped ? CFG.gzip_query : ''), {
    method: 'POST',
    body: payload,
    keepalive: Boolean(keepalive),
    signal: borrowed ? borrowed.signal : undefined,
    credentials: 'omit',
    headers: { 'Content-Type': CFG.content_type }
  }).then(
    function (response) {
      settled()
      delete unanswered[batch.id]
      if (response.ok && batch.token) C.token.accepted(batch.token)
      // Kept for later only when cake may take it then (busy, down); a refusal (wrong key, too big) is final.
      taking = response.ok || CFG.batch.retry_statuses.indexOf(response.status) < 0
      if (!taking) {
        keep(batch)
        return
      }
      C.parked.remove(batch)
      if (eager) {
        eager = false
        sendParked(false)
      }
    },
    function () {
      settled()
      // What was cancelled goes again at once, and so does the first that borrowed and failed: the website's own uploads
      // may have left no room for it. Without keepalive: Firefox takes a moment to give the bytes back.
      if (borrowed && (borrowed === loan || borrowed.signal.aborted)) {
        loan = null
        if (C.off) return
        C.parked.add(batch)
        post(batch, payload, gzipped, false)
        return
      }
      taking = false
      if (unanswered[batch.id]) unanswered[batch.id].failed = C.now()
      else keep(batch)
    }
  )
}

// Parked batches (this page's or an earlier page's of the visit) go again; each keeps its own pv and seq. All of them
// while cake takes uploads; otherwise the batch just sent (sentOne) asks whether it does, or else a parked one. They
// take turns, so that one which cake never takes doesn't hold up the others.
function sendParked(sentOne) {
  if (C.off) return
  var items = C.parked.items().filter(function (item) {
    return !sending[item.id] && !compressing[item.id]
  })
  if (!taking && items.length) items = sentOne ? [] : [items[asked++ % items.length]]
  items.forEach(function (item) {
    dispatch({ id: item.id, body: item.body, token: null, parked: true }, false, false)
  })
}
