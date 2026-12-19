// rrweb-player 2.0.0-alpha.18 (MIT, THIRD_PARTY.md), loaded at run time from the two files cake serves under /static/
// (agentcake/assets.py): the pages bundle no copy of it and add no npm dependency, and every replay opened in a
// visit shares one load. The script is rrweb-player's UMD build, which puts `rrwebPlayer` on window. Only what the
// replay page uses is typed here; rrweb's own docs cover the rest (github.com/rrweb-io/rrweb, packages/rrweb-player).
import type { ReplayEvent } from "@/data/types"
import { resendable, type Resendable } from "./resend"

/** Relative to the page, like the API (api/…), so the pages work under any path. */
const SCRIPT = "static/rrweb-player.umd.cjs"
const STYLES = "static/rrweb-player.css"

/** rrweb's Replayer, inside the player: what plays the events. Times are milliseconds from its first event. */
export type Replayer = {
  play(offsetMs?: number): void
  pause(offsetMs?: number): void
  setConfig(config: { speed?: number; mouseTail?: MouseTail }): void
  /** "finish": 50 ms after it casts its last event (plus, for a last MouseMove, how far before its timestamp its first
   *  position was), the replayer stops and says so, unless events were added since (rrweb's cast function). "start":
   *  it plays from a moment: play(), pause() at a moment, or by itself, a task after it paused as it built a page whose
   *  <link> stylesheet still loads, from where its timer stood (its waitForStylesheetLoad). "load-stylesheet-start": it
   *  built such a page and stopped its timer, which drops every other event due in that frame: it casts them as it next
   *  plays or pauses at a moment, but for those of that page's own millisecond (it skips up to the last event it cast). */
  on(event: "finish" | "start" | "resize" | "fullsnapshot-rebuilded" | "load-stylesheet-start", handler: () => void): void
  addEvent(event: ReplayEvent): void
  /** Where it is, from its first event: the time its timer counted since it last played from a moment (only on its
   *  frames, and not once it has nothing left to cast), plus that moment. */
  getCurrentTime(): number
  /** Its timer: the page's time it read for the last frame it drew in (or as it last started), and clear(), which stops
   *  it and drops what it had left to cast. */
  readonly timer: { readonly lastTimestamp: number; clear(): void }
  readonly wrapper: HTMLElement
  /** The frame the recorded page is built in. */
  readonly iframe: HTMLIFrameElement
}
/** The trail the cursor leaves; its colour comes from a token (replay-cursor.ts reads it from the page). */
export type MouseTail = { strokeStyle: string }

export type PlayerProps = {
  events: ReplayEvent[]
  width: number
  height: number
  autoPlay: boolean
  showController: boolean
  skipInactive: boolean
  speedOption: number[]
  speed: number
  mouseTail: MouseTail
  /** rrweb's own option (the player hands its props on to rrweb): whether casting a recorded focus event focuses that
   *  field in the frame, which takes the page's focus into the recorded page. */
  triggerFocus: boolean
}
/** rrweb-player's Svelte component: the frame that scales the replay into width × height. */
export type Player = {
  getReplayer(): Replayer
  triggerResize(): void
  $set(props: Partial<Pick<PlayerProps, "width" | "height">>): void
  $destroy(): void
}
type PlayerClass = new (options: { target: HTMLElement; props: PlayerProps }) => Player

const player = () => (window as Window & { rrwebPlayer?: { Player?: PlayerClass } }).rrwebPlayer?.Player
let loading: Resendable<PlayerClass> | null = null
let styles: HTMLLinkElement | null = null, styled = false // the stylesheet last asked for; whether it is in
let tries = 0
let arrived = () => {} // a file is in, whichever try asked for it: the last one may have them both now

/** Adds to the page whichever of the two files isn't in yet. A browser gives a second request for an address it still
 *  waits for to the first, so each try after the first has an address of its own (the server reads only the file's
 *  name). A script can't be called back: the one that comes may be an earlier try's. A replay whose stylesheet fails
 *  plays without it (a content blocker can forbid it for good). */
const load = () => new Promise<PlayerClass>((resolve, reject) => {
  const again = tries++ ? `?try=${tries}` : ""
  let unstyled = false // this try's stylesheet failed
  const ready = () => { const Player = player(); if (Player && (styled || unstyled)) resolve(Player) }
  const failed = () => reject(new Error("The replay player didn't load. Reload the page to try again."))
  arrived = ready
  if (!styled) {
    styles?.remove()
    // It applies to nothing (media) until it is in: while one that applies to the page is on its way, Safari draws
    // nothing new on the page, not even that this takes long. Then the sheet's own list says that it applies: at another
    // `media` of the link's, Safari asks for the file again.
    const link = styles = Object.assign(document.createElement("link"), { rel: "stylesheet", href: STYLES + again, media: "not all" })
    link.onload = () => {
      if (link.sheet) link.sheet.media.mediaText = "all"
      styled ||= link.isConnected
      arrived()
    }
    link.onerror = () => { unstyled = true; ready() }
    // First in <head>, so the theme's rules for the player (index.css, "Replay player") come later and win.
    document.head.prepend(link)
  }
  if (!player()) {
    const settled = () => (player() ? arrived() : failed())
    document.head.append(Object.assign(document.createElement("script"), { src: SCRIPT + again, async: true, onload: settled, onerror: settled }))
  }
  ready()
})

/** rrweb-player's class, once its script and stylesheet are in, or the stylesheet failed: the next replay then asks for
 *  that again. A failed load can be tried again. */
export function loadPlayer(): Promise<PlayerClass> {
  if (!loading) {
    loading = resendable(load)
    loading.answer.then(() => { if (!styled) loading = null }, () => { loading = null })
  }
  return loading.answer
}

/** Asks again for those of the player's files that are still on their way. */
export const reloadPlayer = () => loading?.resend()
