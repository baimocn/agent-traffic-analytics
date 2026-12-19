// The registration card the local dashboard shows before anything else until this AgentCake has registered
// (DESIGN.md §6.6). Its words are in src/lib/registration.ts. "View registration data" shows the exact JSON the
// button posts; the button stays off until the email address passes cake's check. The page that shows the card does
// the asking (pages/register.tsx) and tells it how the last press went: being sent, not sent (say why, then Continue:
// no retry, the card asks again next time), or refused for what was typed (say why, keep the form).
// With account (the dashboard at a web address, while no account is set up: pages/login.tsx), the same card sets up the
// account too, in one press: the email address is also the login name (a line says so), a password follows it (with
// the eye: typed once) and its rule, the button is "Create account", and the small print moves under it, where PostHog
// puts its line on terms; its words are ACCOUNT_WORDS, with a version of their own. A press calls onCreate with the
// email address, the password and the registration's text. Its outcomes are the sign-up's too: refused (the server's
// sentence, in an Alert destructive; the password emptied and the cursor in it, the rest kept) or to be tried later
// (warn), and not sent (the account is set up, the registration wasn't: the server's sentence after "Your account is
// set up.", then Continue).
import { useEffect, useId, useRef, useState, type FormEvent } from "react"
import { ArrowRight, Braces, LoaderCircle, TriangleAlert } from "lucide-react"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Button } from "@/components/ui/button"
import { Card, CardContent } from "@/components/ui/card"
import { Checkbox } from "@/components/ui/checkbox"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { PasswordInput } from "@/components/ui/password-input"
import { ACCOUNT_CONSENT_VERSION, ACCOUNT_WORDS, CONSENT_VERSION, REGISTER_WORDS, emailOk, registrationBody, type RegistrationFields, type RegistrationRules } from "@/lib/registration"
import { useSlow } from "@/lib/slow"
import { WORDS } from "@/lib/words"
import { Crumb } from "./crumb"
import { SlowChange } from "./page-state"

/** How the last press of the button went; refused and later are the account's sign-up's (account only). */
export type RegisterOutcome =
  | { state: "ready" }
  | { state: "sending" }
  | { state: "not_sent"; message: string }
  | { state: "invalid"; message: string }
  | { state: "refused"; message: string }
  | { state: "later"; message: string }

export function RegisterCard({ rules, outcome, onRegister, onContinue, initial, account = false, onCreate, focus = true }: {
  rules: RegistrationRules
  outcome: RegisterOutcome
  /** Called once per press with the text to post, the same text "View registration data" shows. */
  onRegister?: (body: string) => void
  /** After a registration that wasn't sent: into the dashboard anyway. */
  onContinue: () => void
  /** Filled-in fields, for the component overview. */
  initial?: Partial<RegistrationFields>
  /** The account in the same form (the dashboard at a web address): presses call onCreate instead. */
  account?: boolean
  /** Called once per press of "Create account" with the email address and the password as typed, and the text to post. */
  onCreate?: (email: string, password: string, body: string) => void
  /** The cursor in the password after a press that didn't set up the account; false in the component overview. */
  focus?: boolean
}) {
  const ids = useId()
  const W = account ? ACCOUNT_WORDS : REGISTER_WORDS
  const secret = useRef<HTMLInputElement>(null)
  const [fields, setFields] = useState<RegistrationFields>({ email: "", company: "", productUpdates: false, ...initial })
  const [password, setPassword] = useState("")
  const [touched, setTouched] = useState(false)
  const [showSent, setShowSent] = useState(false)
  const body = registrationBody(fields, account ? ACCOUNT_CONSENT_VERSION : CONSENT_VERSION)
  const valid = emailOk(fields.email, rules) && (!account || password !== "")
  const sending = outcome.state === "sending", notSent = outcome.state === "not_sent", slow = useSlow(sending)
  const set = (change: Partial<RegistrationFields>) => setFields((f) => ({ ...f, ...change }))
  useEffect(() => {
    if (focus && (outcome.state === "refused" || outcome.state === "later")) secret.current?.focus()
  }, [focus, outcome])
  const submit = (event: FormEvent) => {
    event.preventDefault()
    if (!valid || sending || notSent) return
    if (account) {
      onCreate?.(fields.email.trim(), password, body)
      setPassword("")
    } else onRegister?.(body)
  }
  const hintShown = touched && fields.email.trim() !== "" && !emailOk(fields.email, rules)
  const emailNote = hintShown ? `${ids}-email-hint` : account ? `${ids}-email-name` : undefined
  const smallPrint = <p className="text-xs text-faint-foreground">{W.smallPrint}</p>
  return (
    <div className="mx-auto flex w-full max-w-xl flex-col items-center gap-4">
      <Crumb pose="wave" className="w-28" />
      <Card className="w-full">
        <CardContent className="flex flex-col gap-5">
          <div className="flex flex-col gap-1">
            <h1 className="text-3xl font-semibold minimal:text-2xl minimal:font-bold minimal:tracking-tight">{W.title}</h1>
            <p className="text-lg leading-snug font-extrabold minimal:text-base minimal:font-semibold">{W.subtitle}</p>
          </div>
          <div className="flex flex-col gap-2 text-muted-foreground">
            <p>{W.why}</p>
            <p>{W.stays}</p>
          </div>
          <form className="flex flex-col gap-4" onSubmit={submit} noValidate aria-label={W.title}>
            <fieldset disabled={sending || notSent} className="flex min-w-0 flex-col gap-4">
              <div className="flex flex-col gap-2">
                <Label htmlFor={`${ids}-email`}>{W.email}</Label>
                <Input id={`${ids}-email`} type="email" required autoComplete={account ? "username" : "email"} maxLength={rules.email_max_chars}
                  value={fields.email} onChange={(e) => set({ email: e.target.value })} onBlur={() => setTouched(true)}
                  aria-invalid={hintShown || undefined} aria-describedby={emailNote} />
                {hintShown
                  ? <p id={`${ids}-email-hint`} className="text-xs text-destructive">{W.emailHint}</p>
                  : account && <p id={`${ids}-email-name`} className="text-xs text-muted-foreground">{WORDS.login.loginName}</p>}
              </div>
              {account && (
                <div className="flex flex-col gap-2">
                  <Label htmlFor={`${ids}-password`}>{WORDS.login.password}</Label>
                  <PasswordInput ref={secret} id={`${ids}-password`} required autoComplete="new-password" value={password}
                    aria-describedby={`${ids}-password-hint`} onChange={(e) => setPassword(e.target.value)} />
                  <p id={`${ids}-password-hint`} className="text-xs text-muted-foreground">{WORDS.login.passwordHint}</p>
                </div>
              )}
              <div className="flex flex-col gap-2">
                <Label htmlFor={`${ids}-company`}>{W.company}</Label>
                <Input id={`${ids}-company`} autoComplete="organization" maxLength={rules.company_max_chars}
                  value={fields.company} onChange={(e) => set({ company: e.target.value })} />
              </div>
              <div className="flex items-start gap-3">
                <Checkbox id={`${ids}-updates`} className="mt-0.5" checked={fields.productUpdates}
                  onCheckedChange={(on) => set({ productUpdates: on === true })} aria-describedby={`${ids}-updates-hint`} />
                <div className="flex flex-col gap-1">
                  <Label htmlFor={`${ids}-updates`}>{W.updates}</Label>
                  <p id={`${ids}-updates-hint`} className="text-xs text-muted-foreground">{W.updatesHint}</p>
                </div>
              </div>
            </fieldset>
            {!account && smallPrint}
            {outcome.state === "invalid" && (
              <Alert variant="destructive"><TriangleAlert aria-hidden /><AlertTitle>{W.invalidTitle}</AlertTitle><AlertDescription>{outcome.message}</AlertDescription></Alert>
            )}
            {outcome.state === "refused" && (
              <Alert variant="destructive"><TriangleAlert aria-hidden /><AlertDescription className="break-words">{outcome.message}</AlertDescription></Alert>
            )}
            {outcome.state === "later" && (
              <Alert variant="warn"><TriangleAlert aria-hidden /><AlertDescription className="break-words">{outcome.message}</AlertDescription></Alert>
            )}
            {notSent && (
              <Alert variant="warn"><TriangleAlert aria-hidden /><AlertTitle>{W.notSentTitle}</AlertTitle><AlertDescription>
                {account ? `${ACCOUNT_WORDS.accountSetUp} ${outcome.message} ${W.notSentNext}` : `${outcome.message} ${W.notSentNext}`}
              </AlertDescription></Alert>
            )}
            {slow && <SlowChange />}
            <div className="flex flex-wrap items-center gap-3">
              {notSent
                ? <Button type="button" onClick={onContinue}>{W.continue}<ArrowRight aria-hidden /></Button>
                : <Button type="submit" disabled={!valid || sending} aria-busy={sending || undefined}>{sending && <LoaderCircle className="animate-spin" aria-hidden />}{W.button}</Button>}
              <Button type="button" variant="link" size="sm" aria-expanded={showSent} aria-controls={`${ids}-sent`} onClick={() => setShowSent((open) => !open)}>
                <Braces aria-hidden />{W.seeWhatIsSent}
              </Button>
            </div>
            {showSent && (
              <Card id={`${ids}-sent`} variant="sunk" size="sm" aria-label={W.whatIsSent}>
                <CardContent><pre className="font-mono text-xs break-words whitespace-pre-wrap">{body}</pre></CardContent>
              </Card>
            )}
            {account && smallPrint}
          </form>
        </CardContent>
      </Card>
    </div>
  )
}
