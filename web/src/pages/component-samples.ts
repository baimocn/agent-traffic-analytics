// The fixed sample props of the component overview (./components.tsx) for the components it shows without cake's own
// data: layers, likely intents, a server half, pages, a path funnel, the replay stage and controls with no player
// behind them, a long visit's timeline and row, the upgrade note's three states and agent tags; and which of cake's
// sessions show each row's look.
import { timelineView } from "@/components/cake/timeline"
import type { AgentName, FunnelReport, Intent, IntentKey, LayerReasons, ServerHalf, SessionPage, SessionSummary, TabTrack, VisitUpgrade } from "@/data/types"
import { INTENTS } from "@/lib/intents"
import { TAXONOMY, UNNAMED } from "@/lib/taxonomy"
import type { ReplayState } from "@/lib/use-replay"

/** A layer for each look: a verdict with its reasons, and a layer that is off with no reason given. */
export const LAYER_LOOKS: LayerReasons[] = [
  { layer: "environment", state: "agent", leans: "agent", percent: 99, reasons: [{ kind: "page", tone: "agent", text: "Automation software controls this browser.", detail: "navigator.webdriver is true" }, { kind: "browser", tone: "none", text: "Real GPU, normal screen.", detail: null }] },
  { layer: "verify", state: "off", leans: null, percent: null, reasons: [] },
]
/** An intent's name as the API gives it (agentcake/data/intent.json names). */
const intentLabel = (key: IntentKey) => INTENTS.find((intent) => intent.key === key)?.label ?? key
/** A likely intent for each look, in the API's words (agentcake/data/intent.json): one whose shop pages the settings
 *  name, and one that rests on a product page recognized by a common address, which ends with the note that says so.
 *  The shop's pages are not the demo shop's, so no sample session's sentence is in the release (check:dist). */
export const INTENT_LOOKS: Intent[] = [
  { key: "shopping", label: intentLabel("shopping"), guessed: false,
    reasons: [{ text: "The agent opened the cart (/cart)." }, { text: "The agent reached checkout (/checkout). Didn't open the order page." }] },
  { key: "comparing", label: intentLabel("comparing"), guessed: true,
    reasons: [{ text: "Searched the site 2 times." }, { text: "Opened 4 different product pages." },
      { text: "Some shop pages are recognized by common addresses. Name your shop's pages in Settings to be sure." }] },
]
/** A server half with each kind of row: a plain page request, and a signed one from another network. */
export const SERVER_LOOKS: ServerHalf = {
  pages: [
    { at_ms: 0, path: "/", fetch: { site: "none", mode: "navigate", dest: "document", user: "?1" }, signature: null, same_network: true, same_user_agent: true, same_language: true, reuses: 0 },
    { at_ms: 41250, path: "/pricing", fetch: { site: "same-origin", mode: "navigate", dest: "document", user: null }, signature: { agent: "chatgpt.com", verified: false }, same_network: false, same_user_agent: true, same_language: null, reuses: 1 },
  ],
  network: { country: "US", range: "OpenAI ChatGPT-User", ja4: "t13d1516h2_8daaf6152771", protocol: "HTTP/2", attribution: { text: "IP Geolocation by DB-IP", url: "https://db-ip.com" } },
  note: null,
}
/** Pages of each look: who acted on them (a human, both, an agent only) and a page without actions. */
export const PAGE_LOOKS: SessionPage[] = [
  { path: "/", at_ms: 0, duration_ms: 21300, actions: 3, who: "human" },
  { path: "/pricing?plan=team", at_ms: 21300, duration_ms: 44700, actions: 7, who: "human_agent" },
  { path: "/signup", at_ms: 66000, duration_ms: 4000, actions: 0, who: "agent" },
]
export const FUNNEL_LOOK: FunnelReport = {
  steps: [
    { path: "/pricing", agent: 1, human: 1 },
    { path: "/signup", agent: 1, human: 0 },
  ],
  unreadable: 0,
}
export const nothing = () => undefined
export const EXAMPLE_SITE = "https://shop.example.com/"
/** The replay stage and its controls as they look with no player behind them (the session page plays for real). */

export function stillReplay(address: string, status: ReplayState["status"]): ReplayState {
  return { status, missing: "freed", error: null, timeMs: 52000, playing: false, waiting: false, slow: false, noPage: false, speed: 1, address, mount: nothing,
    play: nothing, pause: nothing, seek: nothing, setSpeed: nothing, jumpTo: nothing, nextHandoff: 80000, jumpToHandoff: nothing, retry: nothing }
}

/** A session of two tabs' replay as it looks with no player behind it: following the visitor, Tab 2 on the stage. */
export const stillTabs = (status: ReplayState["status"]): ReplayState =>
  ({ ...stillReplay(EXAMPLE_SITE, status), tabs: { numbers: [1, 2], view: "follow", shown: 2, segments: [], agent: null, setView: nothing } })

/** A visit of six tabs over 36 minutes: when each tab records and who acted in it. A human in Tab 1, nothing recorded
 *  for 17 minutes, an agent's single actions in Tabs 2 and 3 with the hand-off, then three human tabs without runs. */
const LONG_TABS: TabTrack[] = [
  { tab: 1, start_ms: 0, end_ms: 9_504, segments: [{ who: "human", start_ms: 0, end_ms: 9_504 }] },
  { tab: 2, start_ms: 1_040_000, end_ms: 1_068_000, segments: [{ who: "unsure", start_ms: 1_067_100, end_ms: 1_067_100 }, { who: "agent", start_ms: 1_067_140, end_ms: 1_067_140 }] },
  { tab: 3, start_ms: 1_068_900, end_ms: 1_170_000, segments: [{ who: "unsure", start_ms: 1_104_000, end_ms: 1_104_000 }, { who: "agent", start_ms: 1_169_500, end_ms: 1_169_500 }] },
  { tab: 4, start_ms: 1_480_000, end_ms: 1_555_000, segments: [] },
  { tab: 5, start_ms: 2_160_000, end_ms: 2_166_000, segments: [] },
  { tab: 6, start_ms: 2_199_500, end_ms: 2_205_000, segments: [] },
]
const LONG_MS = 2_205_000
/** That visit's timeline on its session page, the replay 17:40 in. */
export const LONG_VIEW = timelineView({ duration_ms: LONG_MS, segments: LONG_TABS.flatMap((t) => t.segments), handoffs: [{ at_ms: 1_067_140, to: "agent" }] },
  { tabs: LONG_TABS, playheadMs: 1_060_000 })
/** Its row in the session list. */
export const LONG_ROW: SessionSummary = {
  id: "long-visit", verdict: "agent", evidence: null, agent_turns: "human_agent", agent: "Codex in-app browser",
  agent_label: "Codex in-app browser", agent_category: null, agent_operator: null, agent_form: null, certainty: "likely",
  when: "Yesterday 11:02", duration_ms: LONG_MS, pages: 6, share: { human: 27, agent: 73, unsure: 0 }, tabs: LONG_TABS,
}

/** One AgentTag for each kind of label the API writes, as the API gives it: the label put together from the words it
 *  writes them with (judging.en.json names), and beside it the parts it is made of (operator, form): a named agent
 *  (with and without how sure its name is), a product that comes in more than one form, an agent from an operator's
 *  published agent range (with and without what else its evidence shows), and an unnamed one with each thing its
 *  evidence can show, or nothing more. tests/test_attribute.py checks each label is the one the API builds of its
 *  parts. */
const { kinds, separator } = TAXONOMY.names
const joined = (...parts: string[]) => parts.join(separator)
export const AGENT_LOOKS: AgentName[] = [
  { name: "Playwright", label: "Playwright", category: null, operator: null, form: null, certainty: null },
  { name: "ChatGPT", label: joined("ChatGPT", kinds.cloud_browser.label), category: null, operator: null, form: "cloud_browser", certainty: "verified" },
  { name: "Claude in Chrome", label: "Claude in Chrome", category: null, operator: null, form: null, certainty: "likely" },
  { name: "Muse", label: joined("Muse", kinds.cloud_browser.label), category: null, operator: null, form: "cloud_browser", certainty: "likely" },
  { name: null, label: "OpenAI", category: "infrastructure", operator: "OpenAI", form: null, certainty: null },
  { name: null, label: joined("OpenAI", kinds.cloud_browser.label), category: "infrastructure", operator: "OpenAI", form: "cloud_browser", certainty: null },
  ...(["automated", "cloud_browser", "extension"] as const).map((kind): AgentName => (
    { name: null, label: joined(UNNAMED, kinds[kind].label), category: kind, operator: null, form: kind, certainty: null })),
  { name: null, label: UNNAMED, category: "local_agent", operator: null, form: null, certainty: null },
]
/** One SessionRow per look: highlighted (Agent: Human + agent, Agent only), normal (Human, Human on thin evidence),
 *  muted (Script bot). */
export const ROW_LOOKS: ((s: SessionSummary) => boolean)[] = [
  (s) => s.agent_turns === "human_agent", (s) => s.agent_turns === "agent_only", (s) => s.verdict === "human",
  (s) => s.evidence === "thin", (s) => s.verdict === "bot",
]
/** The upgrade note's states: joining, then waiting to begin for disk space for the backup or after the backup failed
 *  (before it begins, every tab is still to join). */
export const UPGRADE_LOOKS: VisitUpgrade[] = [
  { pending_tabs: 3_480, total_tabs: 12_000, waiting: null, needed_bytes: null },
  { pending_tabs: 12_000, total_tabs: 12_000, waiting: "space", needed_bytes: 1_717_986_918 },
  { pending_tabs: 12_000, total_tabs: 12_000, waiting: "backup", needed_bytes: null },
]
