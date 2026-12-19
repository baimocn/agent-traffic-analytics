// The project around every page: the top bar with the website's address. Read from /api/settings as the pages open (once,
// and again after each login), as PostHog 1.0's App read its team's app_url once; the pages that save the domain (the
// onboarding, Settings) tell it the new one. The bar shows no sign that it asks, so it asks again with a page's Try again.
// Until the website has sent a session (/api/setup's recorded.site), "Set up your website" opens the four steps; the
// onboarding tells it when the first session arrives. The top bar is drawn once, for the page's life: in the pages'
// place it shows what the login gate shows (pages/login.tsx: the login page, or what failed), with no address and
// nothing asked until the gate is open; on the dashboard at a web address, "Log out" ends the bar.
import { createContext, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react"
import { AppShell, LogOutButton } from "@/components/cake/app-shell"
import { SlowChange, StaysInView } from "@/components/cake/page-state"
import { ProjectLink } from "@/components/cake/project-link"
import { api, onTryAgain } from "@/data/api"
import { useLoginView } from "@/pages/login"

const Project = createContext<{ setDomain: (domain: string) => void; setConnected: () => void }>({
  setDomain: () => undefined, setConnected: () => undefined,
})

/** For a page that saved site_domain: shows the new one in the top bar. */
export const useSetProjectDomain = () => useContext(Project).setDomain
/** For the page that saw the website's first session: the top bar's "Set up your website" then opens Settings. */
export const useSetWebsiteConnected = () => useContext(Project).setConnected

export function ProjectShell({ children }: { children: ReactNode }) {
  // undefined until /api/settings answers (nothing is shown rather than a guess), then the domain or null
  const [domain, setDomain] = useState<string | null | undefined>(undefined)
  const [connected, setConnected] = useState(false)
  const gate = useLoginView()
  const asking = useRef<{ address?: AbortController; visits?: AbortController }>({}) // the bar's latest request for each
  /** Gives up the bar's request for one of them, whose answer is older than what comes now. For a new one: its signal, and
   *  whether its answer still counts. */
  const anew = (what: "address" | "visits") => {
    asking.current[what]?.abort()
    const mine = asking.current[what] = new AbortController()
    return { signal: mine.signal, counts: () => asking.current[what] === mine }
  }
  useEffect(() => {
    if (!gate.open) return
    const ask = (again: boolean) => { // again: what is known stays when it fails
      const address = anew("address"), visits = anew("visits")
      api.settings(address.signal).then((s) => address.counts() && setDomain(s.site_domain || null), () => address.counts() && !again && setDomain(undefined))
      api.setup(visits.signal).then((s) => visits.counts() && setConnected(s.recorded.site > 0), () => visits.counts() && !again && setConnected(false))
    }
    ask(false)
    const stop = onTryAgain(() => ask(true))
    return () => { stop(); asking.current = {} } // the gate shut (a 401, a Log out): no answer counts, and the next opening asks again
  }, [gate.open])
  // one value for the shell's life, so the pages that hold its functions don't start over when the top bar changes
  const project = useMemo(() => ({
    setDomain: (saved: string) => { anew("address"); setDomain(saved || null) },
    setConnected: () => { anew("visits"); setConnected(true) },
  }), [])
  return (
    <Project.Provider value={project}>
      <AppShell project={!gate.open || domain === undefined ? null : <ProjectLink domain={domain} connected={connected} />}
        logOut={gate.logOut && <LogOutButton onClick={() => { anew("address"); anew("visits"); gate.logOut?.logOut() }} busy={gate.logOut.leaving} />}>
        {/* z-20: over the note of the page it leaves */}
        {gate.slowOut && <StaysInView className="z-20 mb-5"><SlowChange /></StaysInView>}{gate.shown ?? children}
      </AppShell>
    </Project.Provider>
  )
}
