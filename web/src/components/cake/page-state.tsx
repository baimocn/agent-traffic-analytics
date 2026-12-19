// What a page shows before its data is there (DESIGN.md §6.3): PageLoading while /api answers, PageError when it
// can't (CardError inside a card that asks for its own data), and Loaded to pick between them and the page. Once an
// answer takes long (src/lib/slow.ts), PageLoading says so with Try again; SlowNote does where no loading note is
// (earlier data still on the page, Load more), and SlowChange where a change is on its way, in StaysInView on a page that
// scrolls. Made of Crumb, Card, Alert and Button only.
import type { ReactNode } from "react"
import { cn } from "cn"
import { Hourglass, LoaderCircle, RotateCw } from "lucide-react"
import { Alert, AlertDescription } from "@/components/ui/alert"
import { Button } from "@/components/ui/button"
import { Card, CardContent } from "@/components/ui/card"
import type { ApiState } from "@/data/api"
import { WORDS } from "@/lib/words"
import { Crumb } from "./crumb"

/** Quiet on purpose: it fades in only when loading takes a moment, so a quick answer never flashes it (shown at once
 *  with reduced motion, where the fade is off). waiting: a page's own data is on its way (Loaded), marked
 *  data-page="loading" as a replay marks data-replay, so a screenshot waits until the page is drawn. onRetry: the
 *  answer takes long (Loaded); the page goes on waiting for it, and Try again cancels the request and asks again. */
export function PageLoading({ what, waiting = false, onRetry }: { what: string; waiting?: boolean; onRetry?: () => void }) {
  return (
    <div role="status" data-page={waiting ? "loading" : undefined} className="flex animate-in flex-col items-center gap-3 py-10 text-center text-sm text-muted-foreground fade-in fill-mode-both delay-300">
      <div className="flex items-center gap-3"><Crumb pose="look" className="w-16" label={WORDS.crumb.loading} /><span>Loading {what}…</span></div>
      {onRetry && <><p>{WORDS.slow.loading}</p><RetryButton onClick={onRetry} /></>}
    </div>
  )
}

/** The answer to something a page asked for takes long, where no loading note says that it is asked for: above the
 *  earlier data a new one will replace, or under what Load more adds to. Try again cancels the request and asks again. */
export function SlowNote({ text, onRetry }: { text: string; onRetry: () => void }) {
  return <SlowAlert text={text}><RetryButton onClick={onRetry} /></SlowAlert>
}

/** A change (a login, a setting, a deletion) on its way for long. There is no Try again, as the first may still have
 *  worked: the page loaded again asks the server what came of it (text: what it can't say of this one). */
export function SlowChange({ text = WORDS.slow.change }: { text?: string }) {
  return (
    <SlowAlert text={text}>
      <Button type="button" variant="outline" size="sm" onClick={() => window.location.reload()}><RotateCw aria-hidden />{WORDS.slow.reload}</Button>
    </SlowAlert>
  )
}

/** Keeps a note above a page's cards in view under the top bar, however far down the page the change was made that it is
 *  about. */
export function StaysInView({ className, children }: { className?: string; children: ReactNode }) {
  return <div className={cn("sticky top-16 z-10", className)}>{children}</div>
}

function SlowAlert({ text, children }: { text: string; children: ReactNode }) {
  return (
    <Alert variant="info" role="status"><Hourglass aria-hidden />
      <AlertDescription className="flex flex-col items-start gap-2"><span>{text}</span>{children}</AlertDescription></Alert>
  )
}

/** "Try again", after something couldn't load or be done: a page's data, a replay, a log out; busy: the new try is on
 *  its way (off, with a spinner). */
export function RetryButton({ onClick, busy = false }: { onClick: () => void; busy?: boolean }) {
  return (
    <Button variant="outline" size="sm" onClick={onClick} disabled={busy} aria-busy={busy || undefined}>
      {busy ? <LoaderCircle className="animate-spin" aria-hidden /> : <RotateCw aria-hidden />}Try again
    </Button>
  )
}

/** What happened and what to do: the message comes from the API (or says cake can't be reached); retrying: its "Try
 *  again" is on its way. */
export function PageError({ title, message, onRetry, retrying = false }: { title: string; message: string; onRetry?: () => void; retrying?: boolean }) {
  return (
    <Card variant="sunk" role="alert">
      <CardContent className="flex flex-col items-center gap-3 py-6 text-center">
        <Crumb pose="oops" className="w-32" label={WORDS.crumb.error} />
        <h2 className="text-lg font-semibold">{title}</h2>
        <p className="text-sm text-muted-foreground">{message}</p>
        {onRetry && <RetryButton onClick={onRetry} busy={retrying} />}
      </CardContent>
    </Card>
  )
}

/** PageError inside a card whose own request failed while the rest of the page is there (the dashboard's Path
 *  funnel): what failed and why (text) in an Alert, then Try again, as the session list says Load more failed. */
export function CardError({ text, onRetry }: { text: string; onRetry?: () => void }) {
  return (
    <div className="flex flex-col items-start gap-3">
      <Alert variant="destructive"><AlertDescription>{text}</AlertDescription></Alert>
      {onRetry && <RetryButton onClick={onRetry} />}
    </div>
  )
}

/** The page once its data is ready, under a note once newer data takes long; until then PageLoading, or PageError with
 *  "Try again" (none for a missing session: trying again won't bring it back); inCard: CardError instead, for a card's
 *  own data. `what` names the data: "the dashboard", "this session". */
export function Loaded<T>({ state, what, inCard = false, children }: { state: ApiState<T>; what: string; inCard?: boolean; children: (data: T) => ReactNode }) {
  if (state.status === "ready") return <>{state.slow && <SlowNote text={WORDS.slow.earlier} onRetry={state.retry} />}{children(state.data)}</>
  if (state.status === "loading") return <PageLoading what={what} waiting onRetry={state.slow ? state.retry : undefined} />
  const title = `Unable to load ${what}`, onRetry = state.error.status === 404 ? undefined : state.retry
  if (inCard) return <CardError text={`${title}. ${state.error.message}`} onRetry={onRetry} />
  return <PageError title={title} message={state.error.message} onRetry={onRetry} />
}
