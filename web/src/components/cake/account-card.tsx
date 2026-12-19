// Settings' "Your account" on the dashboard at a web address (DESIGN.md §6.5): the account's email address, which is
// its login name (set on the server, with the command that sets the password), and "Change password": the current
// password and a new one, each with the eye (PasswordInput), the new one's rule, what a change does to other browsers,
// and the outline Button. "Forgot password?" at the current password's label shows the server's sentence on setting a
// new password on the server (reset), as on the login page. The page that shows the card (pages/settings.tsx) does the
// asking and tells it how the last press went: on its way, done (Alert ok), refused (the server's sentence: an
// incorrect current password, or a new one the rules refuse; Alert destructive), or to be tried later (the address
// waits, logging in is closed, or no answer; Alert warn). A press empties both fields and puts the cursor back in the
// current password after a press that didn't change it. A hidden username field carries the email address, so a
// password manager knows which login the new password is for.
import { useEffect, useId, useRef, useState, type FormEvent } from "react"
import { CircleCheck, KeyRound, LoaderCircle, TriangleAlert, UserRound } from "lucide-react"
import { Alert, AlertDescription } from "@/components/ui/alert"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { PasswordInput } from "@/components/ui/password-input"
import { useSlow } from "@/lib/slow"
import { WORDS } from "@/lib/words"
import { SettingRow } from "./bits"
import { SlowChange } from "./page-state"

/** How the last press of "Change password" went; each message is the server's sentence, or the page's own when the
 *  server didn't answer. */
export type AccountOutcome =
  | { state: "ready" }
  | { state: "sending" }
  | { state: "done" }
  | { state: "refused"; message: string }
  | { state: "later"; message: string }

const W = WORDS.account, L = WORDS.login

export function AccountCard({ email, reset, outcome, onChange, focus = true, forgotOpen = false }: {
  /** The account's email address (GET /api/login's email). */
  email: string
  /** The server's sentence on setting a new password on the server (GET /api/login's reset). */
  reset?: string
  outcome: AccountOutcome
  /** Called once per press of "Change password" with the current password and the new one, as typed. */
  onChange: (current: string, password: string) => void
  /** The cursor back in the current password after a press that didn't change it; false in the component overview. */
  focus?: boolean
  /** "Forgot password?" pressed already: for the component overview. */
  forgotOpen?: boolean
}) {
  const id = useId()
  const currentField = useRef<HTMLInputElement>(null)
  const [current, setCurrent] = useState("")
  const [password, setPassword] = useState("")
  const [forgot, setForgot] = useState(forgotOpen)
  const sending = outcome.state === "sending", slow = useSlow(sending)
  const filled = current !== "" && password !== ""
  useEffect(() => {
    if (focus && (outcome.state === "refused" || outcome.state === "later")) currentField.current?.focus()
  }, [focus, outcome])
  const submit = (event: FormEvent) => {
    event.preventDefault()
    if (!filled || sending) return
    onChange(current, password)
    setCurrent("")
    setPassword("")
  }
  return (
    <Card>
      <CardHeader><CardTitle icon={UserRound}>{W.title}</CardTitle></CardHeader>
      <CardContent className="flex flex-col gap-3">
        <SettingRow title={L.email} desc={L.loginName} control={<span className="text-sm font-medium break-all">{email}</span>} />
        <form className="flex flex-col gap-4" onSubmit={submit} noValidate aria-label={W.change}>
          <Input type="email" autoComplete="username" value={email} readOnly hidden tabIndex={-1} aria-hidden />
          <fieldset disabled={sending} className="flex min-w-0 flex-col gap-4">
            <div className="flex flex-col gap-2">
              <div className="flex items-center justify-between gap-3">
                <Label htmlFor={`${id}-current`}>{W.current}</Label>
                {reset && (
                  <Button type="button" variant="link" size="sm" className="-my-1 px-0" aria-expanded={forgot}
                    aria-controls={`${id}-reset`} onClick={() => setForgot((open) => !open)}>{L.forgot}</Button>
                )}
              </div>
              <PasswordInput ref={currentField} id={`${id}-current`} autoComplete="current-password" required value={current}
                onChange={(e) => setCurrent(e.target.value)} />
              {forgot && reset && (
                <Alert id={`${id}-reset`} variant="info"><KeyRound aria-hidden /><AlertDescription className="break-words">{reset}</AlertDescription></Alert>
              )}
            </div>
            <div className="flex flex-col gap-2">
              <Label htmlFor={`${id}-new`}>{W.new}</Label>
              <PasswordInput id={`${id}-new`} autoComplete="new-password" required value={password}
                aria-describedby={`${id}-new-hint`} onChange={(e) => setPassword(e.target.value)} />
              <p id={`${id}-new-hint`} className="text-xs text-muted-foreground">{L.passwordHint}</p>
            </div>
          </fieldset>
          {outcome.state === "done" && <Alert variant="ok"><CircleCheck aria-hidden /><AlertDescription>{W.changed}</AlertDescription></Alert>}
          {outcome.state === "refused" && <Alert variant="destructive"><TriangleAlert aria-hidden /><AlertDescription className="break-words">{outcome.message}</AlertDescription></Alert>}
          {outcome.state === "later" && <Alert variant="warn"><TriangleAlert aria-hidden /><AlertDescription className="break-words">{outcome.message}</AlertDescription></Alert>}
          {slow && <SlowChange />}
          <p className="text-xs text-muted-foreground">{W.note}</p>
          <div>
            <Button type="submit" variant="outline" disabled={!filled || sending} aria-busy={sending || undefined}>
              {sending && <LoaderCircle className="animate-spin" aria-hidden />}{W.change}
            </Button>
          </div>
        </form>
      </CardContent>
    </Card>
  )
}
