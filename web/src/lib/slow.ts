// How long the pages wait for an answer (DESIGN.md §6.3). A request has no time limit of its own, so a server that
// takes one and never answers kept a page on its loading note for good. After SLOW_MS the page says that it takes
// longer than usual and how to go on, and it keeps waiting: an answer that comes then is used as any other, so a server
// that is only slow is never taken for a broken one.
import { useEffect, useState } from "react"

/** The longest wait a reader stays with a page without a word (Nielsen's limit, 10 seconds). */
export const SLOW_MS = 10_000
/** A request that shows nowhere (usePoll, src/data/api.ts) is given up after this long, so that the next one can ask:
 *  what a proxy in front of a server gives an answer by default (nginx proxy_read_timeout, an AWS load balancer). */
export const LOST_MS = 60_000

/** Whether `what` has been waited for longer than SLOW_MS. null or false: nothing is waited for; another value than
 *  before: something new is, and the count starts again. For changes of which several can be on their way:
 *  useSlowest(). */
export function useSlow(what: unknown) {
  const [slow, setSlow] = useState(false)
  const waits = what !== null && what !== false
  useEffect(() => {
    if (!waits) return
    const timer = setTimeout(() => setSlow(true), SLOW_MS)
    return () => { clearTimeout(timer); setSlow(false) }
  }, [what])
  return waits && slow
}

/** Whether any of several changes has been on its way for longer than SLOW_MS, each counted from when it was sent:
 *  `timed` takes the answer each one waits for, and gives it back. */
export function useSlowest() {
  const [late, setLate] = useState(0) // how many of them have
  const timed = <T>(answer: Promise<T>) => {
    let isLate = false
    const timer = setTimeout(() => { isLate = true; setLate((n) => n + 1) }, SLOW_MS)
    return answer.finally(() => { clearTimeout(timer); if (isLate) setLate((n) => n - 1) })
  }
  return { slow: late > 0, timed }
}

/** What a field shows once the text it sent was saved: the text as it was saved, unless something else was typed since
 *  (a state's updater). */
export const onceSaved = (sent: string, saved: string) => (typed: string) => (typed === sent ? saved : typed)
