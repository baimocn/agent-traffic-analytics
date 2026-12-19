// What a ReplayEngine (./replay-engine.ts) tells the page about each moment it shows, besides the recorded page rrweb
// draws: the time, the recorded page's address (from the pages its events open, and the session's own list of pages),
// whether the player has a page to show yet, who acted then (on rrweb's cursor, ./replay-cursor.ts), and what the
// replay waits for.
import type { ReplayEvent } from "@/data/types"
import { ReplayCursor } from "./replay-cursor"
import type { EngineOptions, Waits } from "./replay-options"
import { addressAt, clampMs, firstPageIn, pagesIn, type PageAt } from "./replay-timing"
import type { Replayer } from "./rrweb-player"

export class ReplayMoment {
  readonly cursor: ReplayCursor
  private readonly o: EngineOptions
  private readonly replayer: () => Replayer | null // the player's, once it exists
  private pages: PageAt[] = []
  private firstPageMs = Infinity // from this moment on the player has a page to show; -Infinity: from the start
  private pageShown: boolean | null = null // null: not said yet
  private waits: Waits = null
  private shown = -Infinity

  constructor(options: EngineOptions, replayer: () => Replayer | null) {
    this.o = options
    this.replayer = replayer
    this.cursor = new ReplayCursor(options.el, options.segments, options.labels)
  }

  /** The moment shown last, on the session's clock (not held to its length). */
  get shownMs() {
    return this.shown
  }

  /** Events the player starts with: it builds the first page they open straight away, whatever that page's moment. */
  opening(events: ReplayEvent[]) {
    if (firstPageIn(events, this.o.replay.epoch_ms) !== Infinity) this.firstPageMs = -Infinity
    this.pages.push(...pagesIn(events, this.o.replay.epoch_ms))
  }

  /** Events handed over to the player: each page they open shows from its moment. */
  took(events: ReplayEvent[]) {
    this.firstPageMs = Math.min(this.firstPageMs, firstPageIn(events, this.o.replay.epoch_ms))
    this.pages.push(...pagesIn(events, this.o.replay.epoch_ms))
  }

  /** The time (held to the session's length: a replay can end after it, in a session that grew after its page was
   *  read), the page's address and the cursor's owner for a moment. */
  show(ms: number) {
    this.shown = ms
    this.o.on.time(clampMs(ms, this.o.durationMs))
    this.o.on.address(addressAt(this.pages, ms, this.o.replay.start_url, this.o.sessionPages))
    const paged = ms >= this.firstPageMs
    if (paged !== this.pageShown) { this.pageShown = paged; this.o.on.page(paged) }
    const replayer = this.replayer()
    if (replayer) this.cursor.show(replayer, ms)
  }

  /** A new wait ("next": the stage's "Loading the next part"), or the end of one (null, said only once). */
  waiting(what: Waits) {
    if (what || this.waits) { this.waits = what; this.o.on.waiting(what) }
  }
}
