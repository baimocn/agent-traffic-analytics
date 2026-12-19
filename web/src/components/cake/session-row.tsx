// One session in a list: its verdict, who acted (the agent's name badge with how sure the name is, or Unnamed's tag with
// the one grey avatar, as the session page shows them), an Agent session's split, and its timeline (who acted when, at
// their places in the session). Agent rows are highlighted, bot rows are muted. DESIGN.md §6.1
// A session an earlier AgentCake's demo shop recorded says so with a neutral tag, as the source tag did until 0.4.0.
// The row is a link: the hints inside it (the marker's, the tags') open on hover, and the link keeps the focus.
// A session of more than one tab says how many and draws one line like any row, shortened where no tab was recording
// for a minute or more, as the session page's timeline is; one that more than one agent acted in names each of them.
// On a narrow screen a tag that doesn't fit beside the one before it goes to the next line, one wider than its line
// wraps its words, and no tag leaves its row. From md on the session list's names have the room that its longest tag
// takes on one line (17rem, the marker included): there the timeline narrows first.
import { Store } from "lucide-react"
import { Link } from "react-router"
import { Badge } from "@/components/ui/badge"
import type { SessionSummary } from "@/data/types"
import { agentsOf } from "@/lib/taxonomy"
import { duration, integer } from "@/lib/format"
import { cn } from "@/lib/utils"
import { WORDS } from "@/lib/words"
import { AgentTag } from "./avatar"
import { Hint, InsideLink } from "./bits"
import { CrumbHead } from "./crumb"
import { MiniTimeline, rowView, timeLabel } from "./timeline"
import { ThinEvidenceTag, TurnsBadge, VERDICTS, VerdictBadge, isHighlighted } from "./verdict"

/** The agents a row names: every agent of a session more than one acted in, else its one agent (null: Unnamed). */

/** Who acted, as the row names it when no agent's tag does: a bot by its name or as Script bot, else a human. */
function whoActed(s: SessionSummary) {
  if (s.agent) return s.agent
  return s.verdict === "bot" ? VERDICTS.bot.label : WORDS.aHuman
}

/** "Demo shop": the session was recorded in the demo shop, not on the website (its sentence on hover). */
export function DemoShopTag() {
  return <Hint text={WORDS.demoShopAbout} focusable><Badge variant="tag"><Store aria-hidden />{WORDS.demoShop}</Badge></Hint>
}

/** How many tabs a session had: its stretches' tab numbers (a tab recorded in two parts is one tab, as on its page). */
const tabCount = (s: SessionSummary) => new Set(s.tabs?.map((t) => t.tab)).size

/** The row's timeline: one line for the whole visit (rowView), read aloud as who acted when. */
function RowLine({ s }: { s: SessionSummary }) {
  const view = rowView(s)
  return <MiniTimeline view={view} label={s.segments || s.tabs?.some((t) => t.segments.length) ? timeLabel(view.segments) : WORDS.whoUnknown} />
}

export function SessionRow({ s, compact = false, listSearch }: { s: SessionSummary; compact?: boolean; listSearch?: string }) {
  const hi = isHighlighted(s.verdict)
  const bot = s.verdict === "bot"
  return (
    <Link
      to={{ pathname: `/sessions/${s.id}`, search: listSearch }}
      data-highlight={hi || undefined}
      className={cn(
        "items-center rounded-xl border-2 border-line bg-card text-sm transition-transform minimal:border minimal:hover:bg-muted",
        compact ? "flex flex-wrap gap-x-1.5 gap-y-2 px-3 py-2" : "grid grid-cols-[7rem_minmax(17rem,1fr)_minmax(7rem,12rem)_7rem] gap-4 px-4 py-3 shadow-hard-sm hover:-translate-x-px hover:-translate-y-px hover:shadow-hard max-md:grid-cols-[minmax(0,1fr)_auto] max-md:gap-y-2 minimal:hover:translate-none",
        hi && (compact ? "border-l-6 border-l-agent minimal:border-l-3" : "border-l-8 border-l-agent minimal:border-l-3"),
        bot && "border-border opacity-60 shadow-none hover:opacity-100",
      )}
    >
      <InsideLink>
        <VerdictBadge verdict={s.verdict} className={compact ? "mr-1.5" : "justify-self-start"} />
        {/* the compact row is one wrapping line: the badge, the marker and each tag are its own items */}
        <span className={compact ? "contents" : "flex min-w-0 flex-col gap-0.5 max-md:col-span-2"}>
          <b className={cn("font-extrabold minimal:font-semibold", compact ? "contents" : "flex min-w-0 items-center gap-1.5")}>
            {hi && <Hint text={WORDS.rowMarker}><CrumbHead className="size-5 shrink-0" label={WORDS.rowMarker} /></Hint>}
            <span className={compact ? "contents" : "flex min-w-0 flex-wrap items-center gap-1.5"}>
              {s.verdict === "agent" ? agentsOf(s).map((a) => <AgentTag key={a.label} agent={a} />)
                : s.agent && !bot ? <AgentTag agent={agentsOf(s)[0]} /> : <span className="truncate">{whoActed(s)}</span>}
              {s.evidence && <ThinEvidenceTag />}
              {compact && s.demo_shop && <DemoShopTag />}
            </span>
          </b>
          {!compact && (
            <span className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
              {s.demo_shop && <DemoShopTag />}
              {s.agent_turns && <TurnsBadge turns={s.agent_turns} />}
              {tabCount(s) > 1 && `${WORDS.tabCount(integer(tabCount(s)))} · `}{integer(s.pages)} page{s.pages === 1 ? "" : "s"} · {duration(s.duration_ms)}
            </span>
          )}
        </span>
        <span className={cn(compact ? "basis-full" : "max-md:col-span-2 max-md:row-start-2")}>
          {bot ? <span className="text-xs text-faint-foreground">{WORDS.botRow}</span>
            : <RowLine s={s} />}
        </span>
        {!compact && <span className="text-right text-xs text-faint-foreground max-md:row-start-1 max-md:col-start-2">{s.when}</span>}
      </InsideLink>
    </Link>
  )
}
