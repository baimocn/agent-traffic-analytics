// The login page of the dashboard at a web address (DESIGN.md §6.7): Crumb above a Card with the page's title, the
// account's email address and password, and "Log in"; "Forgot password?" at the password's label, as PostHog's, shows
// the server's sentence on setting a new password on the server (reset) under the card. While no account is set up and
// this data folder has registered already (creating), the same card asks for the account: the title "Create your
// account", a lead, the email address and the password, and "Create account" (until the folder has registered, the
// registration card's form asks instead, components/cake/register-card.tsx). The password field has an eye
// (PasswordInput), so it is typed once. The page that shows the card (pages/login.tsx) does the asking and tells it why
// it is shown or how the last press went: the login ended (a request was answered 401), or an account was set up by
// someone else first (the server's sentence, above the login form); on its way; refused (a wrong email address or
// password, or another refusal: the form stays); to be tried later (this address waits, or AgentCake can't be reached:
// the form stays); or shut (no account is set up, or logging in is closed): no form, as no password opens the dashboard
// then. The sentence in an Alert is the server's, which says how long to wait or how to set the password, or the
// page's own when the server didn't answer, or answered with no sentence. A press empties the password, which gets the
// cursor back after a press that didn't log in; the email address stays.
import { useEffect, useId, useRef, useState, type FormEvent } from "react"
import { KeyRound, LoaderCircle, TriangleAlert } from "lucide-react"
import { Alert, AlertDescription } from "@/components/ui/alert"
import { Button } from "@/components/ui/button"
import { Card, CardContent } from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { PasswordInput } from "@/components/ui/password-input"
import { PRODUCT_NAME } from "@/lib/product"
import { useSlow } from "@/lib/slow"
import { WORDS } from "@/lib/words"
import { PageHeader } from "./bits"
import { Crumb } from "./crumb"
import { SlowChange } from "./page-state"

/** Why the login page is shown, how the last press went, or why there is no form: each message is the server's
 *  sentence, or the page's own when the server didn't answer or gave none. */
export type LoginOutcome =
  | { state: "ready" }
  | { state: "ended"; message: string }
  | { state: "sending" }
  | { state: "refused"; message: string }
  | { state: "later"; message: string }
  | { state: "shut"; message: string }

const W = WORDS.login

export function LoginCard({ outcome, onLogIn, creating = false, onCreate, reset, focus = true, forgotOpen = false }: {
  outcome: LoginOutcome
  /** Called once per press of "Log in" with the email address and the password as typed. */
  onLogIn: (email: string, password: string) => void
  /** No account is set up yet and this data folder has registered: the card asks for the account, and presses call
   *  onCreate instead. */
  creating?: boolean
  /** Called once per press of "Create account" with the email address and the password as typed. */
  onCreate?: (email: string, password: string) => void
  /** The server's sentence on setting a new password on the server (GET /api/login's reset), under the card once
   *  "Forgot password?" is pressed. */
  reset?: string
  /** The cursor in the first field when the card opens, and in the password after a press that didn't log in; false
   *  in the component overview. */
  focus?: boolean
  /** "Forgot password?" pressed already: for the component overview. */
  forgotOpen?: boolean
}) {
  const id = useId()
  const secret = useRef<HTMLInputElement>(null)
  const [email, setEmail] = useState("")
  const [password, setPassword] = useState("")
  const [forgot, setForgot] = useState(forgotOpen)
  const sending = outcome.state === "sending", slow = useSlow(sending)
  const filled = email.trim() !== "" && password !== ""
  useEffect(() => {
    if (focus && (outcome.state === "refused" || outcome.state === "later")) secret.current?.focus()
  }, [focus, outcome])
  const submit = (event: FormEvent) => {
    event.preventDefault()
    if (!filled || sending) return
    if (creating) onCreate?.(email, password)
    else onLogIn(email, password)
    setPassword("")
  }
  const title = creating ? W.createTitle : W.title(PRODUCT_NAME)
  const forgotShown = !creating && forgot && Boolean(reset) && outcome.state !== "shut"
  return (
    <div className="mx-auto flex w-full max-w-md flex-col items-center gap-4">
      <Crumb pose="wave" className="w-28" />
      <Card className="w-full">
        <CardContent className="flex flex-col gap-5">
          <PageHeader title={title} lead={creating ? W.createLead : undefined} />
          {outcome.state === "shut" ? <Said variant="warn" message={outcome.message} /> : (
            <form className="flex flex-col gap-4" onSubmit={submit} noValidate aria-label={title}>
              <fieldset disabled={sending} className="flex min-w-0 flex-col gap-4">
                <div className="flex flex-col gap-2">
                  <Label htmlFor={`${id}-email`}>{W.email}</Label>
                  <Input id={`${id}-email`} type="email" autoComplete="username" required autoFocus={focus}
                    value={email} onChange={(e) => setEmail(e.target.value)} />
                </div>
                <div className="flex flex-col gap-2">
                  <div className="flex items-center justify-between gap-3">
                    <Label htmlFor={`${id}-password`}>{W.password}</Label>
                    {!creating && reset && (
                      <Button type="button" variant="link" size="sm" className="-my-1 px-0" aria-expanded={forgot}
                        aria-controls={`${id}-reset`} onClick={() => setForgot((open) => !open)}>{W.forgot}</Button>
                    )}
                  </div>
                  <PasswordInput ref={secret} id={`${id}-password`} required value={password}
                    autoComplete={creating ? "new-password" : "current-password"}
                    aria-describedby={creating ? `${id}-password-hint` : undefined}
                    onChange={(e) => setPassword(e.target.value)} />
                  {creating && <p id={`${id}-password-hint`} className="text-xs text-muted-foreground">{W.passwordHint}</p>}
                </div>
              </fieldset>
              {outcome.state === "refused" && <Said variant="destructive" message={outcome.message} />}
              {(outcome.state === "ended" || outcome.state === "later") && <Said variant="warn" message={outcome.message} />}
              {slow && <SlowChange />}
              <div>
                <Button type="submit" disabled={!filled || sending} aria-busy={sending || undefined}>
                  {sending && <LoaderCircle className="animate-spin" aria-hidden />}{creating ? W.createButton : W.button}
                </Button>
              </div>
            </form>
          )}
        </CardContent>
      </Card>
      {forgotShown && (
        <Alert id={`${id}-reset`} variant="info"><KeyRound aria-hidden /><AlertDescription className="break-words">{reset}</AlertDescription></Alert>
      )}
    </div>
  )
}

/** The sentence about why the login page is shown, about the last press, or about why there is no form. */
function Said({ variant, message }: { variant: "warn" | "destructive"; message: string }) {
  return <Alert variant={variant}><TriangleAlert aria-hidden /><AlertDescription className="break-words">{message}</AlertDescription></Alert>
}
