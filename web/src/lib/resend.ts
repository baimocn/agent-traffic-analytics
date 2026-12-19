// A request whose answer is still waited for, cancelled and sent again (a replay's Try again, DESIGN.md §6.4): whoever
// waits for `answer` keeps waiting for it. The first answer to come settles it, whichever request it is to (a script
// that is given up still runs when it comes); of those that fail, only the one sent last.
export type Resendable<T> = { answer: Promise<T>; resend: () => void }

/** Sends at once; signal: cancels for good. */
export function resendable<T>(send: (signal: AbortSignal) => Promise<T>, signal?: AbortSignal): Resendable<T> {
  let latest = new AbortController(), resend = () => {}
  const answer = new Promise<T>((resolve, reject) => {
    resend = () => {
      latest.abort()
      const mine = latest = new AbortController()
      if (signal?.aborted) mine.abort()
      send(mine.signal).then(resolve, (error: unknown) => { if (mine === latest) reject(error) })
    }
  })
  signal?.addEventListener("abort", () => latest.abort())
  resend()
  return { answer, resend }
}
