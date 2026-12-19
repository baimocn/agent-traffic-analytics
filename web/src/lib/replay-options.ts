// What a ReplayEngine (./replay-engine.ts) is given: the replay it plays and how to read its chunks, where it starts,
// and what it tells the page as it plays.
import type { Actor, ReplayChunk, ReplayInfo, Segment, SessionPage } from "@/data/types"

/** What is still to be read that the replay can't go on without: the next chunk, once playback has got to the end of
 *  what is read ("next"), or the chunks of the moment it was moved to ("move"). */
export type Waits = "next" | "move" | null

export type EngineUpdates = {
  time(ms: number): void
  playing(on: boolean): void
  /** Said anew for each wait, also for one of the same kind (moved again while a move waits); null: nothing more. */
  waiting(what: Waits): void
  address(href: string): void
  /** Whether the player has a page to show at the playhead (false: only the pointer and the clicks). */
  page(shown: boolean): void
  failed(error: unknown): void
  /** Playback reached the replay's end: where the replay ends (endAt), or the moment a jump to play from at or past its
   *  last event went to. */
  ended?(ms: number): void
  /** Playback reached one of the stops: true when another replay takes over from that moment (this one then stands). */
  stop?(ms: number): boolean
  /** Play pressed where the replay ends or past that (or pressed while a move went there): what follows plays, as
   *  playback to that end goes on (following the visitor, the next tab). Without it, the replay plays from its start. */
  playPast?(ms: number): void
}

export type EngineOptions = {
  el: HTMLElement
  /** The replay played: its chunks and start on the session's clock, the clock's epoch, and whether it was cut short. */
  replay: Pick<ReplayInfo, "start_ms" | "start_url" | "epoch_ms" | "chunks" | "missing">
  /** The session's length, and who acted when in what is played (the cursor's name). */
  durationMs: number
  segments: Segment[]
  /** Pages opened in this replay's tab (for SPA routes that emit no rrweb Meta event). */
  sessionPages?: readonly Pick<SessionPage, "at_ms" | "path">[]
  /** The cursor's label for each actor ("Claude in Chrome", "A human", "Unknown"). */
  labels: Record<Actor, string>
  fetchChunk(n: number): Promise<ReplayChunk>
  /** Moments where another replay can take over (where Follow's stretches start): playback stops at each it reaches,
   *  however far one frame takes it, for on.stop to say. */
  stops?: readonly number[]
  /** Where it starts, and whether it plays on from there; by default the replay's start, paused. */
  startMs?: number
  autoplay?: boolean
  /** It starts where another replay handed over (following the visitor, a tab's next part): it plays on from there,
   *  through its tail too, where a jump to play from past its last event ends there at once. */
  goesOn?: boolean
  on: EngineUpdates
}
