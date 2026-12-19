/** The pages' stylesheet, which the build puts after the page's content and not in <head> (index.html, vite.config.ts): a
 *  browser paints nothing at all before a stylesheet of <head> is in, so one whose answer never came left the page blank
 *  for good, without index.html's own words for that.
 *
 *  The pages are drawn once it is in: drawn without it, they would flash unstyled and the charts would measure their
 *  labels in another font. Chromium and Firefox run the page's script after it by themselves; Safari doesn't. */

/** Whether it is in: one that failed has no rules, or none that can be read. */
function isIn(link: HTMLLinkElement) {
  try {
    return Boolean(link.sheet?.cssRules.length)
  } catch {
    return false
  }
}

/** Calls draw with the stylesheet in force, or without it when it can't be had. */
export function whenStyled(draw: () => void) {
  const asked = document.querySelector<HTMLLinkElement>('body > link[rel="stylesheet"]')
  if (!asked || isIn(asked)) return draw() // none on the development server, where the styles come with the script
  // on its way, or it failed before this script ran, and no event tells any more: the same link once more does, and asks
  // for nothing that is on its way
  const link = asked.cloneNode() as HTMLLinkElement
  link.onload = link.onerror = () => { asked.remove(); draw() }
  asked.after(link)
}
