/** The pages' own fonts (DESIGN.md §4): loaded beside the page, never before it.
 *
 *  Nothing waits for a font: the pages draw at once, in the fallback fonts while ours are on their way (font-display:
 *  swap), and index.html preloads ours, so they are usually in by the first paint. Up to 0.6.7 the first paint waited for
 *  every face in document.fonts; on some iPhones, Safari's held about 20 that aren't ours, named "Inter" and "Inter var",
 *  whose loading never ended, and the pages stayed blank.
 *
 *  A chart measures its labels, so it has to measure them again when a font comes in: what measures text takes
 *  useFontsIn(). Only our own faces count, the ones src/styles/tokens.css declares under names that start with OWN: with
 *  another face still loading, document.fonts.ready never resolves and its loadingdone event never comes. */
import { useSyncExternalStore } from "react"

/** What the names of the pages' own fonts start with (tokens.css: "AgentCake Inter"). */
const OWN = "AgentCake "

let fontsIn = 0
const listeners = new Set<() => void>()

function fontCameIn() {
  fontsIn += 1
  for (const listener of listeners) listener()
}

/** Loads the pages' own fonts, each whether or not the page's style draws in it yet, and says when one is in. A font that
 *  fails to load leaves the fallback font; a browser without document.fonts loads them by itself as they are drawn. */
export function loadFonts() {
  for (const face of document.fonts ?? []) {
    // a browser may give a family's name in quotes, as the stylesheet wrote it
    if (face.family.replace(/["']/g, "").startsWith(OWN)) face.load().then(fontCameIn, () => {})
  }
}

/** Calls listener each time one of the pages' fonts comes in; returns what ends that. */
export function onFontIn(listener: () => void) {
  listeners.add(listener)
  return () => { listeners.delete(listener) }
}

/** How many of the pages' fonts are in, for a component that measures its own text: drawn again with every one that
 *  comes in. */
export function useFontsIn(): number {
  return useSyncExternalStore(onFontIn, () => fontsIn)
}
