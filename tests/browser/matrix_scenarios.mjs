// What dashboard_matrix.mjs does to the dashboard, to its fonts and to its server: the scenarios, and the answers to
// everything its pages ask.
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const web = path.join(path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..'), 'web', 'src')
const OTHER_LETTERS = path.join(web, 'assets', 'fonts', 'Fredoka-Variable.ttf')
const LOGIN = '/api/login'
const LOCAL_NAMES = ['127.0.0.1', 'localhost', '[::1]'] // the local page's, which has no login (web/src/pages/login.tsx)
const CLIENT = '203.0.113.7' // the browser's address, as Caddy passes it on (RFC 5737)
const SLOW_ANSWER_MS = 12000 // past the 10 seconds after which a page says that an answer takes long
/** The pages' own font families (web/src/styles/tokens.css), each in one file. */
export const FONTS = ['AgentCake Fredoka', 'AgentCake Inter', 'AgentCake Nunito']

const sample = (name) => JSON.parse(readFileSync(path.join(web, 'data', 'fixtures', `${name}.json`), 'utf8'))
const SAMPLES = {
  ...Object.fromEntries(['overview', 'web', 'funnel', 'settings', 'register'].map((name) => [`/api/${name}`, sample(name)])),
  '/api/setup': { ...sample('setup'), recorded: { sessions: 9, site: 9, agent: 4 } },
  [LOGIN]: { logged_in: true, password_set: true, email: 'owner@example.com' },
}

const sleep = (ms) => new Promise((done) => setTimeout(done, ms))

/** A script's face, as the report of the blank page reproduced it. It loads from the start: while one face does,
 *  document.fonts.ready waits too. */
function scriptsFace() {
  const face = new FontFace('Inter', 'url(/foreign-script.ttf)')
  document.fonts.add(face)
  face.load().catch(() => {})
}
/** The faces the Inter project's own stylesheet declares: "Inter" in nine weights and "Inter var", roman and italic.
 *  None loads before the test asks for it. */
function stylesheetsFaces() {
  const face = (family, weight, style) => `@font-face { font-family: "${family}"; font-weight: ${weight}; font-style: ${style}; src: url("/foreign-${weight.replace(' ', '-')}-${style}.ttf"); }`
  const styles = ['normal', 'italic'], sheet = new CSSStyleSheet() // adopted: a script can add it before the page has a head
  sheet.replaceSync([...Array.from({ length: 9 }, (_, i) => styles.map((style) => face('Inter', `${(i + 1) * 100}`, style))).flat(),
    ...styles.map((style) => face('Inter var', '100 900', style))].join('\n'))
  document.adoptedStyleSheets = [...document.adoptedStyleSheets, sheet]
}
/** How many faces each adds. */
export const FACES = new Map([[scriptsFace, 1], [stylesheetsFaces, 20]])

const ITS_ANSWER = 'its answer'
/** The pages' own files come after ms, and not before the test lets them. */
const after = (ms) => ({ late: true, own: async (route, seen) => { await Promise.all([seen.letGo, sleep(ms)]); return ITS_ANSWER } })
/** The pages' own files whose name ends so aren't answered before the test lets them. */
const silent = (end) => ({ waits: true, blank: true, files: async (route, seen, pathname) => {
  if (pathname.endsWith(end)) await seen.letGo
  return ITS_ANSWER
} })
/** The pages' own files whose name ends so aren't there before the test lets them. */
const missing = (end) => (route, seen, pathname) => (seen.released || !pathname.endsWith(end) ? ITS_ANSWER : route.fulfill({ status: 404, body: '' }))
/** own, api, files: what becomes of a request for one of the pages' own fonts, of /api and for any of the pages' own
 *  files (ITS_ANSWER: it goes on to be answered as any other; nothing: it never is, or it has been).
 *  The fonts: late: they come once the page is drawn (cakeFirst: in Cake); never: they don't come; faces: adds somebody
 *  else's to the page; letters: those load, with Fredoka's letters (else they are never answered).
 *  The server: waits: the page's clock runs, as it is the page's word after 10 seconds that is looked at; again: only
 *  "Try again" brings an answer; blank: there is no page before the test lets its files come (reload: and loads it
 *  again); bare: there is one without its styles, which come when it is loaded again.
 *  first: the others are compared with it. */
export const SCENARIOS = {
  'in-time': { first: true },
  'foreign-never': { faces: [scriptsFace] },
  'foreign-20-never': { faces: [stylesheetsFaces] },
  'foreign-other-letters': { faces: [scriptsFace, stylesheetsFaces], letters: true },
  'own-5s': after(5000),
  'own-30s': { ...after(30000), cakeFirst: true },
  'foreign-never-own-5s': { ...after(5000), faces: [scriptsFace] },
  'own-never': { never: true, own: () => {} },
  'own-404': { never: true, own: (route) => route.fulfill({ status: 404, body: '' }) },
  'own-blocked': { never: true, own: (route) => route.abort('blockedbyclient') }, // a content blocker
  'own-csp': { never: true, csp: "font-src 'none'" },
  'no-web-fonts': { never: true, switchedOff: true }, // the browser takes none, as in iOS's Lockdown Mode
  offline: { offlineFirst: true },
  'no-answer': { waits: true, again: true, api: (seen, pathname) => { // the server takes a request, and that is all
    if (!seen.asked.has(pathname)) seen.asked.set(pathname, seen.tries)
    return seen.asked.get(pathname) < seen.tries ? ITS_ANSWER : undefined
  } },
  'slow-answer': { waits: true, api: async (seen) => { // and not before the page has said that it takes long
    const before = seen.notices
    await sleep(SLOW_ANSWER_MS)
    while (seen.notices === before && !seen.released) await sleep(100)
    return ITS_ANSWER
  } },
  'silent-files': silent(''),
  'silent-styles': silent('.css'),
  'styles-3s': { files: async (route, seen, pathname) => {
    if (pathname.endsWith('.css')) await sleep(3000)
    return ITS_ANSWER
  } },
  // a server that went down meanwhile, or a page that a proxy kept from an earlier version, whose files are gone
  'no-files': { waits: true, blank: true, reload: true, files: missing('') },
  'no-styles': { bare: true, files: missing('.css') },
}

/** The dashboard's address without its last "/", whether it is a local page, and the request its login is. */
export const hosts = ({ url }) => ({ address: url.replace(/\/$/, ''), local: LOCAL_NAMES.includes(new URL(url).hostname), login: `GET ${LOGIN}` })

/** The dashboard's own answer, through the port of 127.0.0.1 given as `through`, with the cookies the browser has for
 *  the dashboard (a request that a page's route sees doesn't show them); headers: its headers changed. */
async function dashboards(route, context, through, headers) {
  if (!through && !headers) return route.continue()
  const request = route.request(), { pathname, search, host } = new URL(request.url())
  const cookie = (await context.cookies(request.url())).map(({ name, value }) => `${name}=${value}`).join('; ')
  const response = await route.fetch(through ? { url: `http://127.0.0.1:${through}${pathname}${search}`,
    headers: { ...request.headers(), host, 'x-cake-client-ip': CLIENT, ...(cookie && { cookie }) } } : {})
  return route.fulfill({ response, ...(headers && { headers: headers(response.headers()) }) })
}

/** Answers everything the pages of a context ask. samples: /api from the samples (the login from the server with a
 *  storage state, which has one); refuse: every font file comes as one the browser can't read, which is how WebKit
 *  takes them in Lockdown Mode. Gives what it saw, fonts and api (the requests; answered: those that got an answer, once
 *  or more), and what the test steers it with:
 *  release() lets the files go, and whatever still waits as the row ends; styled: a stylesheet was let go; notices counts how often the page has said
 *  that it takes long, and tries how often "Try again" was pressed; offline, a test of a path, fails the requests it is
 *  true for. */
export async function answer(context, scenario, { url, through, samples, refuse, 'storage-state': state }) {
  const seen = { fonts: [], api: [], answered: new Set(), asked: new Map(), styled: false, notices: 0, tries: 0, offline: null, released: false }
  seen.letGo = new Promise((done) => { seen.release = () => { seen.released = true; done() } })
  // a second policy, as a proxy in front of the server adds one: both hold
  const withCsp = (headers) => ({ ...headers, 'content-security-policy': [headers['content-security-policy'], scenario.csp].filter(Boolean).join(', ') })
  const answered = async (route) => {
    const request = route.request(), { pathname } = new URL(request.url())
    const foreign = pathname.startsWith('/foreign-'), own = pathname.endsWith('.ttf') && !foreign, api = pathname.startsWith('/api/')
    if (own) seen.fonts.push(path.posix.basename(pathname))
    if (api) seen.api.push(`${request.method()} ${pathname}`)
    if (seen.offline?.(pathname)) return route.abort('internetdisconnected')
    if (foreign) return scenario.letters ? route.fulfill({ path: OTHER_LETTERS, contentType: 'font/ttf' }) : undefined
    if (own && refuse) return route.fulfill({ body: 'no font', contentType: 'font/ttf' })
    if (own && scenario.own && await scenario.own(route, seen) !== ITS_ANSWER) return undefined
    if (api && scenario.api && await scenario.api(seen, pathname) !== ITS_ANSWER) return undefined
    if (pathname.startsWith('/assets/') && scenario.files && await scenario.files(route, seen, pathname) !== ITS_ANSWER) return undefined
    if (api) seen.answered.add(`${request.method()} ${pathname}`)
    if (pathname.endsWith('.css')) seen.styled = true
    if (samples && SAMPLES[pathname] && !(pathname === LOGIN && state)) return route.fulfill({ json: SAMPLES[pathname] })
    return dashboards(route, context, through, scenario.csp && request.isNavigationRequest() ? withCsp : undefined)
  }
  // a page that has gone, or a dashboard that doesn't answer: the request fails, and the page says what it makes of it
  await context.route(`${hosts({ url }).address}/**`, (route) => answered(route).catch(() => route.abort().catch(() => {})))
  for (const face of scenario.faces ?? []) await context.addInitScript(face)
  return seen
}
