// Plays one session's replay on the session's own clock. The engine keeps the time itself, as PostHog's player does
// (sessionRecordingPlayerLogic's updateAnimation): the moment playback started from plus the real time since, times the
// speed. rrweb-player (./rrweb-player.ts) only draws the recorded page at that time (./replay-drawing.ts): its own timer
// and its finish stop wherever it has no event left to cast, as in a stretch of chunks without events or after its last
// event. The chunks come through ./chunk-feed.ts: the player starts with the chunks the start moment needs plus the next
// one, reads each next chunk as playback enters the one before it, reads every chunk before a moment it jumps to, and
// waits (then goes on) where playback gets to a chunk that hasn't arrived. ./replay-moment.ts tells what each moment
// shows besides the recorded page; ./replay-options.ts says what the engine is given and tells. use-replay.ts wraps it.
// In a session of more than one tab it plays one tab's replay on the session's clock, stops at each moment where another
// tab's can take over (where a stretch of Follow starts, however short) and says when it played to its end; started
// where another tab's replay handed over, it plays on from there, through its own tail.
import type { ReplayEvent } from "@/data/types"
import { ChunkFeed } from "./chunk-feed"
import { ReplayDrawing } from "./replay-drawing"
import { ReplayMoment } from "./replay-moment"
import type { EngineOptions } from "./replay-options"
import { clampMs, firstAfter, lastChunkFor, playbackEnd } from "./replay-timing"
import { loadPlayer, type Player, type Replayer } from "./rrweb-player"

/** The playback speeds offered (the first is where it starts). */
export const SPEEDS = [1, 2, 4]
/** rrweb's Replayer needs a page's Meta event and its full snapshot before it can show anything. */
const MIN_EVENTS = 2

/** The replayer takes added events a moment later (rrweb queues them as a microtask); wait for that. */
const afterAdded = () => new Promise((resolve) => setTimeout(resolve, 0))

export class ReplayEngine {
  private readonly o: EngineOptions
  private readonly feed: ChunkFeed
  private collected: ReplayEvent[] = [] // events that arrive before the player exists
  private player: Player | null = null
  private replayer: Replayer | null = null
  private baseMs = 0 // the session moment of the replayer's first event: its time 0
  private endMs = 0 // the session moment of the last event handed over
  private from: number // the playhead while the clock stands (paused, waiting, ended); while it runs, where it started
  private clock: { ms: number; wall: number } | null = null // while playing: a session moment and the page's time then
  private frameWall = 0 // the page's time at the clock's last frame, or its start: rrweb's timer counted to about then
  private speed = SPEEDS[0]
  private drawing: ReplayDrawing | null = null // the recorded page, once the player exists
  private wanted = -1 // the last chunk asked for
  private wantPlaying = false // playing, or to play once the move on its way lands
  private pressed = false // Play pressed while the move on its way reads its chunks: landing at the end, it is Play there
  private endsPastLast = false // the move on its way ends at once at or past the last event (a jump asked to play)
  private seeks = 0 // each move of the playhead: what a move, a wait or an end still on its way checks it is the latest
  private gives = 0 // each hand-over with events: only the last of those handed over together goes on (give())
  private restarting = false // that start is on its way: chunks handed over before it runs go in first
  private ending = 0 // each end a jump passes on a moment later: Pause or a newer one cancels it
  private moving = true // a move still reads its chunks (at first, the start's)
  private readonly stops: number[]
  private readonly moment: ReplayMoment // what the page shows of each moment, besides the recorded page
  private frame = 0
  private destroyed = false

  constructor(options: EngineOptions) {
    this.o = options
    this.from = options.startMs ?? options.replay.start_ms
    this.wantPlaying = options.autoplay ?? false
    this.endsPastLast = !options.goesOn
    this.stops = [...(options.stops ?? [])].sort((a, b) => a - b)
    this.moment = new ReplayMoment(options, () => this.replayer)
    this.feed = new ChunkFeed(options.replay.chunks.length, options.fetchChunk, (events) => this.collect(events))
  }

  private get replay() { return this.o.replay }

  /** Loads the player and the first chunks, and moves to the start moment, paused (or playing, with autoplay). */
  async start() {
    const Player = await loadPlayer()
    if (this.destroyed) return // a player let go of while it loaded asks for nothing (several tabs share their reads)
    await this.ask(lastChunkFor(this.replay.chunks, this.from))
    while (this.collected.length < MIN_EVENTS && !this.feed.complete && !this.destroyed) await this.ask(this.feed.handedOver)
    if (this.destroyed) return
    if (this.collected.length < MIN_EVENTS) throw new Error("This replay has too little content to play. Try opening another session.")
    this.baseMs = this.collected[0].timestamp - this.replay.epoch_ms
    const { clientWidth: width, clientHeight: height } = this.o.el
    // the visitor's focus events leave the page's focus where it is, so the timeline keeps its keys (PostHog's player
    // too: triggerFocus: false in its COMMON_REPLAYER_CONFIG)
    this.player = new Player({ target: this.o.el, props: { events: this.collected, width, height, autoPlay: false, showController: false,
      skipInactive: false, speedOption: SPEEDS, speed: SPEEDS[0], mouseTail: this.moment.cursor.trail(undefined), triggerFocus: false } })
    this.replayer = this.player.getReplayer()
    this.collected = []
    this.feed.handTo((events) => this.give(events))
    // rrweb that played on by itself (after a page's stylesheet) goes on as drawOn() says: from the clock, or as it is at the end
    const restarted = () => { if (this.clock && !this.destroyed) this.drawOn() }
    this.drawing = new ReplayDrawing(this.replayer, this.baseMs, () => this.finished(), restarted)
    this.replayer.on("resize", () => this.moment.cursor.unscale(this.replayer))
    this.moment.cursor.unscale(this.replayer)
    await this.move(this.from, this.wantPlaying, this.endsPastLast)
  }

  /** Plays on from the playhead, through the replay's tail too (from its last event to where it ends). At that end or
   *  past it, what follows plays (on.playPast), else the replay from its start. During a move, from where the move goes,
   *  once it lands; landing at that end or past it, as Play there. */
  play() {
    if (!this.clock && this.feed.complete && this.from >= this.endAt()) return this.playPast(this.from)
    if (!this.moving) return void this.move(this.playhead(), true, false)
    this.pressed = true
    this.wantPlaying = true
    this.endsPastLast = false
    this.o.on.playing(true)
  }

  /** Stops at the playhead, the moment shown with its own events, or where rrweb drew to past it (ReplayDrawing's
   *  pausedAt); a move still reading its chunks lands there, paused. */
  pause() {
    const shown = this.playhead(), stop = this.stops[firstAfter(this.stops, shown)] ?? Infinity
    const at = this.drawing?.pausedAt(shown, stop, this.limit()) ?? shown
    this.wantPlaying = this.pressed = false
    this.ending++
    if (!this.moving) this.moment.waiting(null)
    if (this.clock) this.drawing?.freezeAt(at, this.endMs)
    this.halt(at)
    this.o.on.playing(false)
    this.moment.show(at)
  }

  setSpeed(speed: number) {
    // rrweb's timer counts the time since its last frame at the speed it has at its next one: while it casts, the clock
    // counts on from that frame of rrweb's (a long one doesn't count twice), else from its own last frame
    const casting = this.drawing?.casting(this.endMs) ?? false
    if (this.clock) this.clock = casting && this.drawing ? this.drawing.bend() : { ms: this.clockMs(this.frameWall), wall: this.frameWall }
    this.speed = speed
    this.replayer?.setConfig({ speed })
    // rrweb that stands, with nothing to cast, would count all the time since at the new speed once a later event wakes
    // it: it starts again from the clock. A mouse movement's positions it still has to cast go on at the new speed.
    if (this.clock && this.drawing?.playing && !casting) this.drawOn()
  }

  /** Shows a moment of the session (and plays on from it when `play`): first reads every chunk it needs, then moves the
   *  player. A jump to or past the last event of a replay read whole ends there: nothing is left to play. */
  seek(ms: number, play = this.wantPlaying) {
    return this.move(clampMs(ms, this.o.durationMs), play, true)
  }

  /** The playhead, on the session's clock, not held to its length (a replay can end after it, in a session that grew):
   *  while the clock runs, the moment its last frame showed. */
  playhead() {
    return this.clock ? this.moment.shownMs : this.from
  }

  /** The player keeps the stage's size (called when the stage changes size). */
  resize() {
    if (!this.player) return
    this.player.$set({ width: this.o.el.clientWidth, height: this.o.el.clientHeight })
    this.player.triggerResize()
    this.moment.cursor.unscale(this.replayer)
  }

  destroy() {
    this.moment.waiting(null)
    this.destroyed = true
    this.clock = null
    cancelAnimationFrame(this.frame)
    this.player?.$destroy()
    this.player = this.replayer = this.drawing = null
  }

  /** The playhead goes to a moment at once; the player follows once it has the chunks the moment needs, playing or
   *  paused as Play and Pause last asked by then (Play pressed meanwhile plays on through the tail: no endJump; landing
   *  at the replay's end or past it, it is Play there). */
  private async move(target: number, play: boolean, endsPastLast: boolean) {
    const mine = ++this.seeks
    this.moving = true
    this.pressed = false
    this.wantPlaying = play
    this.endsPastLast = endsPastLast
    this.moment.waiting("move")
    // the clock stands at the moment asked for, and rrweb stops drawing the moments it leaves (its page's animations too)
    this.drawing?.rest()
    this.halt(target)
    // a jump that ends where it lands (every chunk read, at or past the last event) never shows Pause
    this.o.on.playing(play && !(endsPastLast && this.feed.complete && target >= this.endMs))
    this.moment.show(target)
    try {
      await this.ask(lastChunkFor(this.replay.chunks, target))
      await afterAdded()
    } catch (error) {
      if (mine === this.seeks && !this.destroyed) this.fail(error)
      return
    }
    if (mine !== this.seeks || !this.replayer || this.destroyed) return
    this.moving = false
    this.moment.waiting(null)
    if (this.pressed && this.feed.complete && target >= this.endAt()) return this.playPast(target)
    const atEnd = this.endsPastLast && this.feed.complete && target >= this.endMs
    if (this.wantPlaying && atEnd) return this.endJump(target, mine)
    this.land(target)
    this.o.on.playing(this.wantPlaying)
    this.moment.show(target)
  }

  /** A jump asked to play from at or past the replay's last event ends there at once: nothing is left to play. rrweb
   *  plays from there, as from any jump asked to play (0.6.4's end tests jump again the moment it does), and is paused
   *  before the page is drawn, the moment shown with its own events (a page that shows them all, as in the replay's
   *  tail, goes on and stops as it is); a move from there stays paused, as the button says. Follow goes on from there
   *  once start() resolved (the replay is ready first), unless Pause or a newer move came. */
  private endJump(at: number, mine: number) {
    this.wantPlaying = false
    this.drawing?.playOn(at, this.endMs)
    queueMicrotask(() => { if (mine === this.seeks && !this.destroyed) this.drawing?.freezeAt(at, this.endMs) })
    this.o.on.playing(false)
    this.moment.show(at)
    const end = ++this.ending
    void afterAdded().then(() => { if (end === this.ending && mine === this.seeks && !this.destroyed) this.o.on.ended?.(at) })
  }

  /** Play at the replay's end or past it: what follows, as the page says (Follow's next tab), else from the start. */
  private playPast(at: number) {
    if (this.o.on.playPast) this.o.on.playPast(at)
    else void this.move(this.baseMs, true, false)
  }

  /** The clock's moment, not held to the session's length (the replay's end can come after it, in a session that grew). */
  private clockMs(wall = performance.now()) {
    return this.clock ? this.clock.ms + (wall - this.clock.wall) * this.speed : this.from
  }

  /** The playhead lands at a moment: paused there, or the clock runs from there a frame at a time (from the replay's
   *  first event, where rrweb starts drawing, if before it), as Play and Pause last asked. rrweb that rests there, with
   *  every event up to it cast, reads on through chunks still to come. */
  private land(at: number) {
    if (!this.wantPlaying) return this.drawing?.freezeAt(at, this.endMs)
    this.drawing?.playOn(at, this.endMs)
    this.from = Math.max(at, this.baseMs)
    this.count(this.from)
    if (!this.drawing?.playing) this.readOn()
  }

  /** The clock counts on from a moment, now, as rrweb's timer started there does. */
  private count(ms: number) {
    this.frameWall = performance.now()
    this.clock = { ms, wall: this.frameWall }
    this.later()
  }

  /** The clock's next frame, asked for after rrweb's: rrweb draws first in each frame. */
  private later() {
    cancelAnimationFrame(this.frame)
    this.frame = requestAnimationFrame(this.tick)
  }

  /** The clock stands at a moment: no frame is asked for until it runs again. */
  private halt(ms: number) {
    this.from = ms
    this.clock = null
    cancelAnimationFrame(this.frame)
  }

  /** The clock stands at a moment and rrweb rests where it is. */
  private stand(ms: number) {
    this.halt(ms)
    this.drawing?.rest()
  }

  /** One frame of playback: the playhead moves on; another replay takes over at a stop on the way, it stops where the
   *  replay ends, or it waits at a chunk not read yet (every event before that chunk's start has been handed over). The
   *  clock reads the time rrweb read as it drew, first in the frame (else the time the frame started; never before the
   *  clock itself did): the playhead shows what rrweb drew, however late the frame began or long rrweb drew. */
  private readonly tick = (frameAt: number) => {
    this.frameWall = Math.max(frameAt, this.clock?.wall ?? frameAt, this.drawing?.readAt() ?? frameAt)
    this.drawing?.frame()
    const ms = this.clockMs(this.frameWall), limit = this.limit(), until = Math.min(ms, limit)
    for (let n = firstAfter(this.stops, this.moment.shownMs); n < this.stops.length && this.stops[n] <= until; n++) {
      if (this.o.on.stop?.(this.stops[n])) return this.stand(this.stops[n]) // another replay takes over there
    }
    if (ms >= limit && !this.feed.complete) return this.hold(limit)
    // a replay started past its end, where another handed over, ends where it started. rrweb still casting towards the
    // end (a movement's last position: its frame came late) gets one more frame
    if (ms >= limit && !this.drawing?.casting(this.endMs)) return this.reachEnd(Math.max(limit, this.from))
    this.moment.show(until)
    const last = lastChunkFor(this.replay.chunks, until)
    if (last > this.wanted) {
      const mine = this.seeks
      this.ask(last).catch((error: unknown) => { if (mine === this.seeks && !this.destroyed) this.fail(error) })
    }
    this.frame = requestAnimationFrame(this.tick)
  }

  /** Playback got to a chunk that hasn't arrived: it waits there, then goes on from there, or, paused while it waited,
   *  shows that moment with what the chunk brought (rrweb rests meanwhile: shown paused there, it would cast the
   *  chunk's events of that moment once as they come and again as it plays on). */
  private hold(at: number) {
    this.stand(at)
    this.moment.show(at)
    this.moment.waiting("next")
    const mine = this.seeks // a move since wins
    this.ask(this.feed.handedOver).then(afterAdded).then(() => {
      if (mine !== this.seeks || this.destroyed) return
      this.moment.waiting(null)
      this.land(at)
      this.moment.show(at)
    }, (error: unknown) => { if (mine === this.seeks && !this.destroyed) this.fail(error) })
  }

  /** A chunk didn't come: playback stops where it is, and the page says so (Try again). */
  private fail(error: unknown) {
    this.moving = false
    this.wantPlaying = false
    this.moment.waiting(null)
    this.stand(this.playhead())
    this.o.on.failed(error)
  }

  /** Playback got to where the replay ends: it stops there, the moment shown with its own events (whether or not rrweb
   *  cast them yet), and says so, for Follow to go on from that moment. */
  private reachEnd(at: number) {
    this.wantPlaying = false
    this.drawing?.freezeAt(at, this.endMs)
    this.halt(at)
    this.o.on.playing(false)
    this.moment.show(at)
    this.o.on.ended?.(at)
  }

  /** rrweb cast its last event and stopped: it sets off a finish 50 ms after that cast (later after a last MouseMove),
   *  whatever moved it since, so a finish from before a move can stop it before it cast what was due. While the clock
   *  runs it plays on from there, building the page anew with every event due (a finish while it plays forgets what it
   *  cast). Once it cast all it was handed, it stays stopped (started again, it would build the page anew, and finish)
   *  and reads on through chunks still to come. */
  private finished() {
    if (!this.clock || this.destroyed) return
    if (this.drawing?.castTo(this.endMs)) this.readOn()
    else this.drawOn()
  }

  /** rrweb stopped (its finish paused the page's recorded media) or rests while the clock runs: chunks still to come are
   *  read now, up to the first that brings events, which start rrweb again from the clock (give()), its media too, as
   *  0.6.4 read on at each finish. */
  private readOn() {
    const mine = this.seeks, lastMs = this.endMs
    if (!this.feed.complete) this.ask(this.feed.handedOver).then(() => {
      if (mine === this.seeks && this.clock && this.endMs === lastMs) this.readOn() // that chunk had no event
    }, () => {}) // a chunk that failed is asked for again where playback needs it, and fails playback there
  }

  /** rrweb plays on from the clock, never past what was handed over (a hidden page's clock goes on without frames, and
   *  an event handed over later than rrweb's moment would be cast at once, out of the page's sight); the clock counts
   *  on from there with rrweb's timer, which starts once rrweb built the page. At the replay's end, rrweb that cast up
   *  to there stays as it is: played from the end, the moment a page opens there, it would build that page anew. */
  private drawOn() {
    const ms = Math.min(this.clockMs(), this.limit())
    if (this.feed.complete && ms >= this.limit() && this.drawing?.castTo(this.endMs)) return
    this.drawing?.playFrom(ms)
    this.count(ms)
  }

  /** How far playback goes with the events handed over: where it ends, or where the first chunk not handed over starts. */
  private limit() {
    return this.feed.complete ? this.endAt() : this.replay.chunks[this.feed.handedOver].start_ms
  }

  /** Where playback ends, on the session's clock, with the events handed over so far. */
  private endAt() {
    return playbackEnd(this.endMs, Boolean(this.replay.missing), this.o.sessionPages ?? [], this.o.durationMs)
  }

  private ask(last: number) {
    this.wanted = Math.max(this.wanted, last)
    return this.feed.through(last).catch((error: unknown) => {
      this.wanted = this.feed.handedOver - 1 // a chunk that failed is asked for again as soon as playback wants it
      throw error
    })
  }

  private collect(events: ReplayEvent[]) {
    this.collected.push(...events)
    this.moment.opening(events)
    this.note(events)
  }

  /** rrweb takes a chunk's events. Stopped (after its finish), it would keep them without playing them; standing, with
   *  nothing to cast, it would count all the time it stood at the speed it has when they wake it: it plays on from the
   *  clock once it took them (each in a microtask), and once it took those of every chunk handed over before that,
   *  before a frame can end the replay without them. Still casting (a mouse movement's last positions), it takes them
   *  as they come and keeps its casts; one that wakes its timer asks for rrweb's frame, and the clock's comes after it. */
  private give(events: ReplayEvent[]) {
    if (!events.length) return
    const restart = this.restarting || (this.clock !== null && !this.drawing?.casting(this.endMs))
    for (const event of events) this.replayer?.addEvent(event)
    this.drawing?.added(events[0].timestamp - this.replay.epoch_ms)
    this.moment.took(events)
    this.note(events)
    if (restart) this.restarting = true
    const mine = ++this.gives
    queueMicrotask(() => {
      if (mine !== this.gives) return
      this.restarting = false
      if (!this.clock || this.destroyed) return
      if (restart) this.drawOn()
      else this.later()
    })
  }

  /** The session moment of the last event handed over. */
  private note(events: ReplayEvent[]) {
    const last = events.at(-1)
    if (last) this.endMs = Math.max(this.endMs, last.timestamp - this.replay.epoch_ms)
  }
}
