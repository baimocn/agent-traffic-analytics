// The login in front of the dashboard at a web address (DESIGN.md §6.7). Until this browser has logged in, every page
// shows the login page, and once it has, the page it was opening (the address keeps its route); a request answered
// 401 (the login ended: after 14 days, or a new password set on the server) brings the login page back, with what the
// server said. Nothing else is asked before a login, so the login page shows no data. The local page has no login:
// opened at one of its names nothing is asked (a 404 shows in the browser's console as an error), elsewhere GET
// /api/login answers 404, and the pages open as before, with no "Log out". The gate only decides: the project
// shell (pages/project.tsx) keeps the one top bar the page opened with and shows the login page, or what failed, in
// the pages' place, and nothing below it asks for data until the gate is open. While no account is set up, the login
// page asks for one (whoever opens the dashboard first sets it up, as PostHog's first sign-up): until this data folder
// has registered, in the registration card's form, which registers it in the same press (the registration card then
// doesn't ask again); after, in the login card's own short form. Setting it up logs this browser in; if someone set one
// up meanwhile, the login form shows with what the server said. Data: GET /api/login, whose reset sentence (how to set
// the password again on the server) shows under the login card once "Forgot password?" is pressed; the card's button
// posts the email address and the password (to /api/signup while no account is set up, then the registration to
// /api/register), the top bar's "Log out" ends the login (web/README.md). As PostHog 1.0.0's login (Django's: a login
// page in front of every page, back to the page asked for, logout ends the login). No code copied.
import { createContext, useContext, useEffect, useState, type ReactNode } from "react"
import { LoginCard, type LoginOutcome } from "@/components/cake/login-card"
import { PageError } from "@/components/cake/page-state"
import { RegisterCard, type RegisterOutcome } from "@/components/cake/register-card"
import { api, asApiError, loggedIn, onLoginLost, useApi, type ApiError, type ApiState } from "@/data/api"
import type { LoginState } from "@/data/types"
import type { RegistrationRules } from "@/lib/registration"
import { PRODUCT_NAME } from "@/lib/product"
import { useSlow } from "@/lib/slow"
import { WORDS } from "@/lib/words"

/** GET /api/login on the local page, which has no login. */
const LOCAL = 404
/** The names the local page answers at (agentcake/site_origin.py's LOOPBACK_NAMES: its API refuses any other Host),
 *  as location.hostname writes them. The dashboard at a web address answers only at its dashboard_url's name, never one
 *  of these (defaults.json): a page at one of them is the local page. */
const LOCAL_NAMES = ["127.0.0.1", "localhost", "[::1]"]
/** GET or POST /api/login while no password logs in: no account is set up, or logging in is closed. */
const NO_PASSWORD = 503, CLOSED = 403
/** POST /api/login from an address that waits after failed login attempts; 0: no answer at all (ApiError). */
const WAITS = 429, UNREACHED = 0
/** POST /api/signup once an account is set up (by someone else first, or on the server): log in with it instead; POST
 *  /api/register once this data folder has registered. */
const TAKEN = 409

/** The first answer on its way, the pages (local: no login; in: logged in, leaving while Log out is on its way), the
 *  login page (creating: no account is set up and this data folder has registered, so the login card asks for one),
 *  the registration card with the account in it (signing_up: no account is set up and the folder hasn't registered),
 *  or what failed (busy: its "Try again" on its way). */
type Gate =
  | { at: "asking" }
  | { at: "local" }
  | { at: "in"; leaving: boolean }
  | { at: "out"; outcome: LoginOutcome; creating: boolean }
  | { at: "signing_up"; outcome: RegisterOutcome; rules: RegistrationRules }
  | { at: "failed"; title: string; error: ApiError; retry: () => void; busy: boolean }

const ASKING: Gate = { at: "asking" }
const out = (outcome: LoginOutcome, creating = false): Gate => ({ at: "out", outcome, creating })
/** While a Log out is on its way (from the top bar or from "Try again"), or after one failed: only then does a Log out's
 *  answer change the page. A 200 to any of them emptied this browser's cookie (web/README.md): the login page shows. */
const leaving = (gate: Gate | null) => (gate?.at === "in" && gate.leaving) || gate?.at === "failed"

/** What the shell around the pages takes from the gate: whether anything may be asked (open), what to show in the
 *  pages' place (the login page or what failed; null: the pages), the first answer while it is on its way (first: for
 *  the pages' loading note, pages/register.tsx), "Log out" (null: no login to end), whether one takes long (slowOut),
 *  and whether the sign-up already asked for the registration in this page (registrationAsked: the registration card
 *  doesn't ask again until the page is opened again). */
export type LoginView = {
  open: boolean; shown: ReactNode; first: Pick<ApiState<LoginState>, "slow" | "retry">
  logOut: { logOut: () => void; leaving: boolean } | null; slowOut: boolean; registrationAsked: boolean
}

/** Open with nothing shown and no "Log out" without a gate, as the local page. */
const View = createContext<LoginView>({
  open: true, shown: null, first: { slow: false, retry: () => undefined }, logOut: null, slowOut: false, registrationAsked: false,
})

export const useLoginView = () => useContext(View)

/** The local page, at one of its names, has no gate: the pages open, with no "Log out" (View's default). */
export function LoginGate({ children }: { children: ReactNode }) {
  return LOCAL_NAMES.includes(window.location.hostname) ? <>{children}</> : <AskingGate>{children}</AskingGate>
}

function AskingGate({ children }: { children: ReactNode }) {
  const asked = useApi((signal) => api.loginState(signal), [])
  const [now, setNow] = useState<Gate | null>(null) // what logging in or out, or a 401, made of the first answer
  const [registrationAsked, setRegistrationAsked] = useState(false)
  useEffect(() => {
    // a login page already shown keeps what it says (a request sent before it, answered 401 after, changes nothing);
    // while a Log out is on its way, the login page shows as the Log out shows it, with nothing said
    onLoginLost((said) => setNow((was) => (was?.at === "out" || was?.at === "signing_up" ? was
      : out(was?.at === "in" && was.leaving ? { state: "ready" } : { state: "ended", message: said }))))
    return () => onLoginLost(null)
  }, [])
  const gate = now ?? (asked.status === "loading" ? ASKING : first(asked))
  /** How to set the password again on the server, from the first answer (a login's too, for after Log out). */
  const reset = asked.status === "ready" ? asked.data.reset : undefined
  const logIn = (email: string, password: string) => {
    setNow(out({ state: "sending" }))
    api.logIn(email, password).then(() => {
      loggedIn()
      setNow({ at: "in", leaving: false })
    }, (e: unknown) => setNow(out(refused(asApiError(e)))))
  }
  const create = (email: string, password: string) => {
    setNow(out({ state: "sending" }, true))
    api.signUp(email, password).then(() => {
      loggedIn()
      setNow({ at: "in", leaving: false })
    }, (e: unknown) => setNow(notCreated(asApiError(e), (outcome) => out(outcome, true))))
  }
  /** The registration card's press: the account first (the registration needs a login), then the registration. Once
   *  the account is set up, a registration that can't be sent says so after "Your account is set up.", and Continue
   *  opens the pages; either way the registration card doesn't ask again in this page. A 409 to the registration: this
   *  data folder registered meanwhile, from another tab. */
  const signUp = (rules: RegistrationRules) => (email: string, password: string, body: string) => {
    const signingUp = (outcome: RegisterOutcome): Gate => ({ at: "signing_up", outcome, rules })
    setNow(signingUp({ state: "sending" }))
    api.signUp(email, password).then(() => {
      loggedIn()
      setRegistrationAsked(true)
      const opened = () => setNow({ at: "in", leaving: false })
      return api.register(body).then(opened, (e: unknown) => {
        const error = asApiError(e)
        if (error.status === TAKEN) return opened() // registered from another tab meanwhile
        setNow((was) => (was?.at === "signing_up" ? signingUp({ state: "not_sent", message: error.message }) : was))
      })
    }, (e: unknown) => setNow(notCreated(asApiError(e), signingUp)))
  }
  const logOut = () => {
    setNow((was) => (was?.at === "failed" ? { ...was, busy: true } : { at: "in", leaving: true }))
    api.logOut().then(() => setNow((was) => (leaving(was) ? out({ state: "ready" }) : was)), (e: unknown) => setNow((was) =>
      leaving(was) ? { at: "failed", title: WORDS.login.logOutFailed, error: asApiError(e), retry: logOut, busy: false } : was))
  }
  const slowOut = useSlow((gate.at === "in" && gate.leaving) || (gate.at === "failed" && gate.busy))
  const view: LoginView = {
    open: gate.at === "local" || gate.at === "in",
    shown: gate.at === "out" ? <LoginCard outcome={gate.outcome} onLogIn={logIn} creating={gate.creating} onCreate={create} reset={reset} />
      : gate.at === "signing_up" ? <RegisterCard account rules={gate.rules} outcome={gate.outcome} onCreate={signUp(gate.rules)} onContinue={() => setNow({ at: "in", leaving: false })} />
        : gate.at === "failed" ? <PageError title={gate.title} message={gate.error.message} onRetry={gate.retry} retrying={gate.busy} />
          : null,
    first: asked,
    logOut: gate.at === "in" ? { logOut, leaving: gate.leaving } : null,
    slowOut,
    registrationAsked,
  }
  return <View.Provider value={view}>{children}</View.Provider>
}

/** What the first answer of GET /api/login opens: the pages, the login page (asking for the account while none is set
 *  up: in the registration card's form until this data folder has registered; with no form when logging in is closed:
 *  the server's sentence says how to set the password again), or the error with "Try again". */
function first(asked: Exclude<ApiState<LoginState>, { status: "loading" }>): Gate {
  if (asked.status === "ready") {
    const { logged_in, password_set, registered, email_pattern, email_max_chars, company_max_chars } = asked.data
    if (logged_in) return { at: "in", leaving: false }
    if (password_set !== false) return out({ state: "ready" })
    if (registered === false && email_pattern && email_max_chars && company_max_chars) {
      return { at: "signing_up", outcome: { state: "ready" }, rules: { email_pattern, email_max_chars, company_max_chars } }
    }
    return out({ state: "ready" }, true)
  }
  const { status, message } = asked.error
  if (status === LOCAL) return { at: "local" }
  if (status === NO_PASSWORD || status === CLOSED) return out({ state: "shut", message })
  return { at: "failed", title: `Unable to load ${PRODUCT_NAME}`, error: asked.error, retry: asked.retry, busy: false }
}

/** The page after a press of "Create account" that didn't set it up: the login form, with the server's sentence, once
 *  an account is set up (someone set one up first); still asking (asking: the form it was asked on), to be tried later,
 *  when the address waits or the server didn't answer; else still asking, refused (an email address or a password the
 *  rules refuse). */
function notCreated({ status, message }: ApiError, asking: (outcome: { state: "refused" | "later"; message: string }) => Gate): Gate {
  if (status === TAKEN) return out({ state: "ended", message })
  if (status === WAITS || status === UNREACHED) return asking({ state: "later", message })
  return asking({ state: "refused", message })
}

/** The login page after a press that didn't log in: shut when no password logs in now, to be tried later when the
 *  address waits or the server didn't answer, else refused (an incorrect email address or password, or the request
 *  itself). */
function refused({ status, message }: ApiError): LoginOutcome {
  if (status === NO_PASSWORD || status === CLOSED) return { state: "shut", message }
  if (status === WAITS || status === UNREACHED) return { state: "later", message }
  return { state: "refused", message }
}
