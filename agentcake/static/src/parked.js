// AgentCake page script, part: the batches kept in sessionStorage until cake has taken them (transport.js).
//
// A copy is kept of a batch whose upload the browser may end with the page, and of one that cake didn't take. The page
// sends it again in its turn, and so does the tab's next page. Together they hold at most CFG.batch.pending_max_bytes.

C.parked = {
  /** The batches kept now, oldest first: { id, body }. */
  items: function () {
    try {
      var items = JSON.parse(C.store.get(CFG.storage.pending) || '[]')
      return Array.isArray(items) ? items : []
    } catch (e) {
      return []
    }
  },
  /** Keeps a copy of the batch. Whether one is kept now. */
  add: function (batch) {
    if (batch.parked) return true
    var items = C.parked.items()
    var chars = batch.body.length
    items.forEach(function (item) {
      chars += item.body.length
    })
    var stored = chars <= CFG.batch.pending_max_bytes
    if (stored) {
      items.push({ id: batch.id, body: batch.body })
      stored = C.store.set(CFG.storage.pending, JSON.stringify(items))
    }
    batch.parked = stored
    return stored
  },
  /** Takes the batch's copy out: cake took the batch, or refused it for good. */
  remove: function (batch) {
    if (!batch.parked) return
    var items = C.parked.items().filter(function (item) {
      return item.id !== batch.id
    })
    if (items.length) C.store.set(CFG.storage.pending, JSON.stringify(items))
    else C.store.remove(CFG.storage.pending)
    batch.parked = false
  },
  /** Takes every copy out (the visitor said no). */
  clear: function () {
    C.store.remove(CFG.storage.pending)
  }
}
