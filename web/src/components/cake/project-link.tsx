// The project in the top bar: one AgentCake is one project, its website, as PostHog 1.0's team with its app_url.
// Its address opens the site in a new tab. Until it is set, "Set up your website": the four steps (the home page) while
// the website hasn't sent a session, as PostHog 1.0 sent its owner to its setup page; Settings ("Your website", where
// the address is set) once it has. On hover and on focus it says it opens in a new tab.
import { ExternalLink, Globe } from "lucide-react"
import { Link } from "react-router"
import { Button } from "@/components/ui/button"
import { siteAddress } from "@/lib/format"
import { Hint } from "./bits"

/** Its words end in "…" where the bar has no room for them, so that the bar's end stays in view. */
const NARROWS = "sm:min-w-0 sm:shrink"

export function ProjectLink({ domain, connected }: { domain: string | null; connected: boolean }) {
  if (!domain) {
    return <Button asChild variant="ghost" size="sm" className={NARROWS}><Link to={connected ? "/settings" : "/"}><Globe aria-hidden /><span className="truncate max-sm:sr-only">Set up your website</span></Link></Button>
  }
  return (
    <Hint text={`Open ${domain} in a new tab`}>
      <Button asChild variant="ghost" size="sm" className={NARROWS}>
        <a href={siteAddress(domain)} target="_blank" rel="noreferrer">
          <Globe aria-hidden /><span className="max-w-40 truncate max-sm:sr-only">{domain}</span><ExternalLink aria-hidden className="max-sm:hidden" />
        </a>
      </Button>
    </Hint>
  )
}
