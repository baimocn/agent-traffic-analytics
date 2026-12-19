// The replay of one session for React: a ReplayEngine (./replay-engine.ts) on the element `mount` is given, and
// what the stage, the controls and the timeline show. The page passes how to fetch a chunk (only pages call the API)
// and the cursor's label for each actor. A session of more than one tab plays one tab's replay at a time
// (./replay-tabs.ts picks which): when playback reaches the start of another tab's stretch (the engine stops at each,
// however short), or the shown replay runs out while the session goes on, or the owner picks another view, the player
// opens that tab's replay at the same moment of the session's clock, playing on if it was playing (through that tab's
// tail too); a jump asked while a tab's replay loads starts it again from there. The chunks already read are kept, so
// going back costs no request. While the replay waits for long (slow, ./slow.ts: as it opens, as playback gets to a
// chunk that isn't in, or as it is moved to a moment whose chunks aren't), Try again asks anew for what is on its way,
// the chunks and the player's own files: the replay stays where it is.
import { useEffect, useMemo, useRef, useState } from "react"
import type { Actor, ReplayChunk, ReplayMissing, Segment, SessionDetail } from "@/data/types"
import { asApiError } from "@/data/api"
import { ReplayEngine, SPEEDS } from "./replay-engine"
import { nextAfter, openingMs, openingView, playable, sourceAt, sourcesOf, tabNumbers, type ReplayView } from "./replay-tabs"
import type { Waits } from "./replay-options"
import { addressAt, clampMs, handoffJump } from "./replay-timing"
import { resendable } from "./resend"
import { reloadPlayer } from "./rrweb-player"
import { useSlow } from "./slow"

export { SPEEDS }
export type { ReplayView }

/** loading: the player or its first chunks are on their way · ready · failed: they didn't come · missing: no replay. */
export type ReplayStatus = "loading" | "ready" | "failed" | "missing"

/** A session of more than one tab: its tab numbers, what the replay shows, the tab on the stage with who acted when
 *  in it and its agent's name, and how to pick. */
export type ReplayTabs = {
  numbers: number[]; view: ReplayView; shown: number; segments: Segment[]; agent: string | null; setView(view: ReplayView): void
}

export type ReplayState = {
  status: ReplayStatus
  /** Why there is no replay or only part of one (from the API), else null. */
  missing: ReplayMissing | null
  /** What went wrong, when status is failed. */
  error: string | null
  /** The playhead, on the session's clock. */
  timeMs: number
  playing: boolean
  /** Playing, but the next chunk hasn't arrived yet. */
  waiting: boolean
  /** Loading or waiting for long: the stage says so, with Try again. */
  slow: boolean
  /** Ready, but no page was recorded up to the playhead: the stage shows only the pointer and the clicks. */
  noPage: boolean
  speed: number
  /** The address of the page at the playhead. */
  address: string
  /** The player's element: the stage gives it to the engine. */
  mount: (element: HTMLDivElement | null) => void
  play(): void
  pause(): void
  seek(ms: number): void
  setSpeed(speed: number): void
  /** Moves the replay to a moment and plays from there (a page's row in the pages section, Jump to hand-off). */
  jumpTo(ms: number): void
  /** Where "Jump to hand-off" goes from here; null when the session has no hand-off. */
  nextHandoff: number | null
  jumpToHandoff(): void
  retry(): void
  /** Set only for a session of more than one tab. */
  tabs?: ReplayTabs
}

/** fetchChunk: chunk n of the replay (tab: the tab's id, in a session of more than one); labels: the cursor's label for
 *  each actor when the agent acting is the one named. */
export function useReplay(d: SessionDetail, fetchChunk: (n: number, signal: AbortSignal, tab?: string) => Promise<ReplayChunk>,
  labels: (agent: string | null) => Record<Actor, string>): ReplayState {
  const sources = useMemo(() => sourcesOf(d), [d])
  const [element, mount] = useState<HTMLDivElement | null>(null)
  const [view, setViewState] = useState<ReplayView>(() => openingView(d, sources))
  const initialMs = openingMs(d, sources, view)
  const [shown, setShown] = useState(() => sourceAt(d, sources, view, initialMs, 0))
  const source = sources[shown]
  const canPlay = playable(source.replay)
  const [status, setStatus] = useState<ReplayStatus>(canPlay ? "loading" : "missing")
  const [error, setError] = useState<string | null>(null)
  const [timeMs, setTimeMs] = useState(initialMs)
  const [playing, setPlaying] = useState(false)
  const [waits, setWaits] = useState<Waits>(null)
  const [waited, setWaited] = useState(0) // the waits so far, Try again's too: each has a count of its own (slow)
  const [paged, setPaged] = useState(true)
  const [speed, setSpeedState] = useState(SPEEDS[0])
  const [address, setAddress] = useState(() => addressAt([], initialMs, source.replay.start_url, source.pages))
  const [attempt, setAttempt] = useState(0)
  const slow = useSlow((status === "loading" || waits) && `${attempt}.${waited}`)
  const engine = useRef<ReplayEngine | null>(null)
  const start = useRef({ ms: initialMs, play: false, goesOn: false }) // where the next engine starts, and how
  const now = useRef({ view, shown, playing, speed, status }) // what the player is now: a switch sets it at once
  now.current = { view, shown, playing, speed, status }
  const chunks = useRef(new Map<string, Promise<ReplayChunk>>()) // the tabs' chunks read so far (several tabs only)
  const fetches = useRef<AbortController | null>(null)
  const onTheWay = useRef(new Set<() => void>()) // how to ask again for each chunk asked for and not in yet

  useEffect(() => {
    const controller = new AbortController()
    fetches.current = controller
    chunks.current = new Map()
    return () => controller.abort()
  }, [d])

  /** Starts a source's replay from a moment, playing on or not: another source, or the one shown again (a jump asked
   *  while it loaded: it then waits for nothing only the moment before needed). It goes on from there as playback does,
   *  or as a jump does (`jump`: to play from past the replay's last event ends there). From now on the replay shown
   *  until then says nothing more (an end or a stop it had on its way would undo this) and asks for nothing more (a
   *  player still loading would read chunks the next one waits behind); its wait for a chunk is over. Every switch
   *  starts a new engine, also two at once that come back to the replay React shows. */
  const switchTo = (index: number, ms: number, play: boolean, jump = false) => {
    const next = sources[index], status = playable(next.replay) ? "loading" : "missing", shownMs = clampMs(ms, d.timeline.duration_ms)
    const outgoing = engine.current
    engine.current = null
    outgoing?.destroy()
    start.current = { ms, play, goesOn: !jump }
    setAttempt((n) => n + 1)
    now.current = { ...now.current, shown: index, playing: play, status }
    setShown(index)
    setTimeMs(shownMs)
    setPlaying(play)
    setWaits(null)
    setAddress(addressAt([], ms, next.replay.start_url, next.pages))
    setStatus(status)
  }
  /** The playhead, not held to the session's length (a replay can end after it, in a session that grew): the engine's,
   *  or where the next one starts. Another view opens there. */
  const rawMs = () => engine.current?.playhead() ?? start.current.ms
  const ended = (ms: number) => {
    const next = nextAfter(d, sources, now.current.view, now.current.shown, ms)
    if (next) switchTo(next.index, next.ms, true)
  }
  /** Play where the tab's replay ends or past that (played or jumped to): it goes on as playing to that end does, with
   *  the next tab of the view; once nothing follows, the session plays again from its start. (Before that end, in the
   *  tail after a jump there, the engine plays on to it.) */
  const playPast = (ms: number) => {
    const next = nextAfter(d, sources, now.current.view, now.current.shown, ms)
    if (next) switchTo(next.index, next.ms, true)
    else seekTo(0, true)
  }
  /** Following the visitor, playback that reaches the start of another tab's stretch goes on in that tab from there. */
  const stopAt = (ms: number) => {
    if (now.current.view !== "follow") return false
    const wanted = sourceAt(d, sources, "follow", ms, now.current.shown)
    if (wanted === now.current.shown) return false
    switchTo(wanted, ms, true)
    return true
  }
  /** Reads a chunk, which Try again can ask for anew until it is in. */
  const read = (n: number, signal: AbortSignal, tab?: string) => {
    const { answer, resend } = resendable((own) => fetchChunk(n, own, tab), signal)
    const over = () => { onTheWay.current.delete(resend) }
    onTheWay.current.add(resend)
    answer.then(over, over)
    return answer
  }
  /** The chunk for an engine: a session of one tab reads it with the engine's own request, as it always did; several
   *  tabs keep what they read, so a tab shown again reads nothing twice. */
  const chunkOf = (n: number, signal: AbortSignal) => {
    if (source.id === null) return read(n, signal)
    const kept = chunks.current, key = `${source.id}:${n}`
    let found = kept.get(key)
    if (!found) {
      found = read(n, fetches.current?.signal ?? signal, source.id)
      found.catch(() => kept.delete(key))
      kept.set(key, found)
    }
    return found
  }

  // fetchChunk and labels are new functions and objects on every render; the session, the source shown and the attempt
  // say when the player must start again. A session of one tab starts at its replay's start, paused, at the first
  // speed, every time; a tab taken over goes on from the moment and at the speed the player was at.
  useEffect(() => {
    if (!element || !canPlay) return
    const controller = new AbortController()
    /** What the engine says, while it is the one shown (switchTo and the cleanup below let go of it). */
    const live = <A extends unknown[]>(update: (...args: A) => void) => (...args: A) => { if (engine.current === current) update(...args) }
    const fail = live((e: unknown) => {
      setError(asApiError(e).message)
      setStatus("failed")
      setPlaying(false)
    })
    const wait = live((what: Waits) => {
      setWaits(what)
      if (what) setWaited((n) => n + 1)
    })
    const single = source.id === null
    const current: ReplayEngine = new ReplayEngine({
      el: element, replay: source.replay, durationMs: d.timeline.duration_ms, segments: source.segments, sessionPages: source.pages, labels: labels(source.agent),
      fetchChunk: (n) => chunkOf(n, controller.signal),
      ...(single ? {} : { startMs: start.current.ms, autoplay: start.current.play, goesOn: start.current.goesOn }),
      stops: d.follow?.map((stretch) => stretch.start_ms),
      on: { time: live(setTimeMs), playing: live(setPlaying), waiting: wait, address: live(setAddress), page: live(setPaged),
        failed: fail, ended: live(ended), stop: (ms) => engine.current === current && stopAt(ms), ...(single ? {} : { playPast: live(playPast) }) },
    })
    engine.current = current
    setStatus("loading")
    setPaged(true)
    if (single) setSpeedState(SPEEDS[0])
    current.start().then(live(() => {
      if (!single) current.setSpeed(now.current.speed)
      setStatus((was) => (was === "failed" ? was : "ready")) // its first move can fail after start() read what it needs
    }), fail)
    const observer = new ResizeObserver(() => current.resize())
    observer.observe(element)
    return () => {
      controller.abort()
      observer.disconnect()
      current.destroy()
      engine.current = null
    }
  }, [element, d, canPlay, attempt, shown])

  // the playhead at a moment another replay shows (following the visitor, another tab's stretch; a tab's later part)
  // shows that replay. React runs this after its commit, in the same task or a later one: what it reads is what the
  // player is now (a click in between can have switched to another replay, still loading).
  useEffect(() => {
    const state = now.current
    if (sources.length < 2 || state.status !== "ready") return
    const at = rawMs(), wanted = sourceAt(d, sources, state.view, at, state.shown)
    if (wanted !== state.shown) switchTo(wanted, at, state.playing)
  }, [timeMs, view, status])

  const pick = (ms: number) => sourceAt(d, sources, now.current.view, ms, now.current.shown)
  /** Moves a session of several tabs to a moment of its length: another tab's replay when that tab is shown then; within
   *  the tab shown, at once, or, while its replay loads, by starting it again from there. */
  const seekTo = (ms: number, play: boolean) => {
    const at = clampMs(ms, d.timeline.duration_ms), wanted = pick(at)
    if (wanted !== now.current.shown || now.current.status === "loading") switchTo(wanted, at, play, true)
    else void engine.current?.seek(at, play)
  }
  const nextHandoff = handoffJump(d.timeline.handoffs, timeMs, d.replay.handoff_lead_ms)
  const jumpTo = (ms: number) => seekTo(ms, true)
  const tabs: ReplayTabs | undefined = sources.length < 2 ? undefined : {
    numbers: tabNumbers(sources), view, shown: source.tab ?? 1, segments: source.segments, agent: source.agent,
    setView: (picked) => {
      now.current.view = picked
      setViewState(picked)
      const at = rawMs(), wanted = sourceAt(d, sources, picked, at, now.current.shown)
      if (wanted !== now.current.shown) switchTo(wanted, at, now.current.playing)
    },
  }
  return {
    status, missing: source.replay.missing, error, timeMs, playing, waiting: waits === "next", slow, noPage: status === "ready" && !paged, speed, address, mount, nextHandoff,
    play: () => engine.current?.play(),
    pause: () => engine.current?.pause(),
    seek: (ms) => (sources.length > 1 ? seekTo(ms, now.current.playing) : void engine.current?.seek(ms)),
    setSpeed: (value) => { setSpeedState(value); engine.current?.setSpeed(value) },
    jumpTo: (ms) => (sources.length > 1 ? jumpTo(ms) : void engine.current?.seek(ms, true)),
    jumpToHandoff: () => { if (nextHandoff !== null) (sources.length > 1 ? jumpTo(nextHandoff) : void engine.current?.seek(nextHandoff, true)) },
    retry: () => {
      if (status !== "failed") {
        setWaited((n) => n + 1)
        reloadPlayer()
        return [...onTheWay.current].forEach((resend) => resend())
      }
      setError(null)
      start.current = { ms: rawMs(), play: false, goesOn: false }
      setAttempt((n) => n + 1)
    },
    ...(tabs && { tabs }),
  }
}
