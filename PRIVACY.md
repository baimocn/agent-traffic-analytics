# Privacy in AgentCake

What AgentCake records about the visits to your website, what it never records, where it keeps what it records,
for how long, and how to delete it. It is written for site owners. A notice you can adapt for your own visitors is
in [`docs/privacy-notice-template.md`](docs/privacy-notice-template.md). Neither file is legal advice.

## What AgentCake is for

For each visit to a website, AgentCake looks for signs that a human, an AI agent or both used the page. When it
recognizes the agent, it also gives its name. It does not try to find out who a visitor is. What it records can still
name one, such as a name your page shows in a replay or an e-mail address in a page's address (below). A site that signs
its visitors in can have each of them counted once across browsers and devices: AgentCake then keeps a one-way hash of
the site's own id for the visitor, never the id ("Counting a signed-in visitor once", below).

## What the page script records

The page script, `cake.js`, is the one line a site adds. It records:

- **The session replay** (rrweb): the page and how it changes. Every form input is masked: only its length is kept.
  Text typed into editable elements (`contenteditable`) is masked the same way. Elements marked `data-cake-private`,
  password fields and payment card fields (`autocomplete="cc-…"`) are not recorded at all: the replay shows an empty
  box of their size. So are the parts of your pages you list on the settings page ("Mask elements",
  the `hide_selectors` setting, CSS selectors). All other text on your pages is recorded, including personal details,
  such as the e-mail address on an account page. To keep this text out of replays, mark its element with
  `data-cake-private` or add the element to Mask elements.
- **Raw input events**: where the mouse, pointer or finger was and when, wheel and scroll movements, and whether each
  event came from the device (the browser's `isTrusted`). A key press is kept only as its time and its class (letter,
  digit, space, symbol, delete, enter, tab, modifier, arrow, unidentified, other), never which key. An input is kept only as the
  kind of input (typed, pasted, deleted, …) and the field's length, never the text. Nothing typed into a private
  element is kept, not even its timing.
- **What the browser shows about itself**: user agent and client hints, screen and window sizes, time zone, the
  graphics renderer, traces automation tools leave, the results of the bundled BotD and botscent checks, how many
  media devices of each kind exist (no names), whether a few fonts are installed, whether the browser recognises a system
  font name only Apple's systems have while it says it runs on another system (one answer: yes, no or can't tell; no
  font names or sizes leave the page), and when an agent product's own
  marks (such as Claude in Chrome's "working" tag) appeared on the page and went away: which mark and when, nothing
  else of the page.
- **Where the visit came from**: the domain of the page that linked to yours (the host of `document.referrer`, such
  as `www.google.com`, never that page's address), the campaign parameters in the address of the page the visitor
  arrived on (`utm_source`, `utm_medium`, `utm_campaign`, `utm_content`, `utm_term` and `gad_source`, each cut to 200
  characters), and which ad-click parameters that address carries (`gclid`, `fbclid`, `msclkid` and the others listed
  in `agentcake/data/cakejs.json`): their names only. (The page's address, which every upload carries, still holds
  its whole query string, values included, as it always has.) With them, the browser's language and its time zone offset, which the
  environment record above also holds.
- **A visitor id**: a random id the script keeps in the visitor's browser (localStorage) and sends with each upload,
  so that AgentCake can count visitors. It is made from nothing about the device or the visitor, and it expires a
  year after the visitor's last page view on your site ("What the script keeps in the visitor's browser", below).
- **An identify hash, only when your site calls `window.cake.identify(id)`** (after a visitor signs in, with your own
  id for them): the SHA-256 hash of your site key, a colon and that id, made in the visitor's browser. Only the hash is
  sent; the id itself never leaves the browser. The script keeps it with the visitor id and sends it with every later
  upload from that browser ("Counting a signed-in visitor once", below).
- **The server middleware token** the site's own server puts in the page's response, when the site runs AgentCake's
  middleware (below).

The rules are in `agentcake/data/privacy.json` and are not settings: no configuration turns input masking off or makes
private elements recorded; `hide_selectors` can only hide more. One setting adds to what the script looks at:
`hook_dom` (off unless you turn it on) wraps your site's own document lookups to notice an automation tool calling
them; when one does, it records the method, its first argument and the calls that led to it, never anything typed. The upload format is [`docs/collect-format.md`](docs/collect-format.md).

## What AgentCake keeps of each upload

- **The visit**: when it began and when it was last seen, the page's address, the browser's User-Agent, whether the
  browser said it is automated (`navigator.webdriver`), the `Sec-Fetch-*` headers of the upload request, and whether
  the upload came from your site or from another one (another site's uploads are kept, but left out of the dashboard).
  A visit is one session: every tab of your site in one browser, until no tab has seen activity for 30 minutes, and for
  24 hours at most. Each tab's part of it is recorded and classified on its own. For an older page script that does
  not share a session across tabs, AgentCake joins its tabs by the visitor id with the same rules; such a session can
  run a little over 24 hours, as a tab's part is never cut in two.
- **Each upload's header**: when it was made and when it arrived, the page's address at that moment, why it was sent,
  how many records of each kind it held, and what `cake.js` itself had to drop.
- **Refused uploads**: only how many, per reason.
- **Classifications**: AgentCake's own conclusions and the reasons for them: whether the session is Human, Agent or
  Script bot, for a Human or Agent session a timeline of when a human or an agent acted (or when AgentCake couldn't
  tell), and the agent's name. When it can't name the agent, it keeps what it found instead, such as a company or a
  cloud browser.
- **Likely intents**: each session's likely intent, such as Shopping or Browsing, and the reasons for it. A reason
  names a page by its path, without what follows `?` or `#`, so anything in the path itself, such as the order number
  in `/checkout/order-received/4512/`, is kept in it. A reason says that a visitor searched the site or typed on a page,
  never what they searched for or typed.

The dashboard groups sessions by the following details:

- The visitor ID.
- The identify hash, if the session has one.
- The path of each page view, such as `/pricing` for `https://example.com/pricing?plan=pro#faq`.
- The referring domain, campaign parameters, and ad-click parameter names.
- The channel that these details determine, such as Organic Search.
- The browser, operating system, and device type from the User-Agent.
- The language and time zone offset.

The dashboard also groups sessions by the country, region, and city of each visitor's IP address. This location data
is available only on a server with `trust_lb` turned on. AgentCake finds the location in the server's city database, as
described below.

Under **Why this classification**, the session page shows only the reasons that help tell a human from an agent.
AgentCake also keeps other reasons with each classification. These reasons never change a classification. For example,
a browser's time zone or languages might not match the country of its IP address. Many sessions might also come from
one IP address. The dashboard doesn't show these reasons.

For each upload request, AgentCake keeps the following data:

- The values of the `User-Agent`, `Accept-Language`, `Origin`, and `Host` headers.
- The values of the `Sec-Fetch-*` headers and the Web Bot Auth headers.
- The values of the low-entropy client hints `Sec-CH-UA`, `Sec-CH-UA-Mobile`, and `Sec-CH-UA-Platform`.
- The names of all request headers, in their original order.
- The request's origin.

For all other headers, AgentCake keeps only the header name. AgentCake doesn't store the values of cookies,
credentials, the `Referer` header, or headers that a proxy adds. For the referring page, the page script sends only
the domain, as described above.

The `Host` header contains the host name of your site or of AgentCake. This header never contains a visitor's host
name. When you run `agentcake doctor`, it compares the `Host` value with the host name of its
test upload.

On a server with `trust_lb` turned on, AgentCake also keeps the following data:

- The country, region, and city of the IP address. AgentCake looks up this location in the server's city database.
  AgentCake doesn't read location data from request headers.
- The published IP range that contains the address, such as an AI provider's range for its agents.
- The kind of network: a relay such as iCloud Private Relay, a CDN, or a cloud provider.
- Connection details from your load balancer: the TLS fingerprint (JA4) and the protocol.
- The Web Bot Auth signature headers in the request.
- A salted hash of the address.
- A salted hash of the network that contains the address. For IPv4, the network is a /24 block. For IPv6, the network
  is a /48 block.

Both hashes are HMACs that use a random salt stored in the AgentCake database. By default, AgentCake replaces this
salt every 30 days. To change this period, use the `ip_salt_days` setting.

During each period, the hashes show whether two uploads came from the same address or network. When the salt changes,
older hashes can no longer be matched to an address.

The visitor's IP address is never stored. On a server, AgentCake uses the address temporarily for these steps, and then
discards it:

- AgentCake looks up the address's published range and location.
- AgentCake hashes the address with the salt.
- AgentCake uses the server middleware's token to check whether the upload came from the same network as the page
  request.

AgentCake's log doesn't hold it either, and neither does the log of the Caddy that AgentCake's Docker Compose file runs.
Any other web server, proxy or CDN in front of AgentCake has logs of its own, which can hold visitors' addresses. If you
run your own Caddy, [`SERVER.md`](SERVER.md#install-with-systemd) shows how to leave them out of its log.

The location comes from a city database on the server. This database is DB-IP's IP to City Lite, which is available
under the CC BY 4.0 license. AgentCake never sends the address to a third party for a lookup.

AgentCake downloads the database on the server once a month. To download it at any other time, run
`agentcake lists update`. For each upload, AgentCake stores the country, region, and city from the database. The collector reads the address only on a server where `trust_lb` is enabled.

## The server middleware

When your site's server runs AgentCake's middleware (`edge/`), it signs a token into each page's response and
`cake.js` forwards it. AgentCake keeps each token it verifies: when your server saw the request, the path (without
the query string), the request's `Sec-Fetch-*` and `Sec-Purpose` headers, `Accept-Language`, the low-entropy client
hints, the User-Agent, the names (not the values) of the request's headers, the Web Bot Auth `Signature-Agent` and
whether a signature came with it, botscent's verdict if your server runs botscent, and a network key: the first 16
hex characters of an HMAC of the address's /24 (IPv4) or /48 (IPv6) and the day, keyed with the secret your server
and AgentCake share. The key is not the address. Anyone who has the secret, which is kept in the same data folder,
could work out the /24 or /48 by trying every network; never the full address.

## Your web server's log

Optional, for a site without the middleware: `agentcake logs import`, run on the machine that holds your web server's
access log, reads the log where it lies and sends its page requests to your own AgentCake (on the same machine, or the
server you name with `--to`), signed with the secret they share. A request that matches no visit is dropped whole.
When a request matches a visit, AgentCake keeps the following data:

- The values of the `User-Agent` and `Accept-Language` headers.
- The values of the low-entropy client hints `Sec-CH-UA`, `Sec-CH-UA-Mobile`, and `Sec-CH-UA-Platform`.
- The values of the `Sec-Fetch-*` and `Sec-Purpose` headers and the Web Bot Auth headers.
- The request method and response status.
- The request path, without the query string.
- The published IP range that contains the address.
- The two salted hashes of the address.
- The result of the Web Bot Auth signature check.

If the server has the city database, AgentCake also keeps the country, region, and city of the address. AgentCake
never stores the address, the query, cookies, or credentials. For details, see "Server logs" in
[`SERVER.md`](SERVER.md).

## What it never records

What is typed, which keys are pressed, passwords, card numbers, the content of private elements, cookies (the script
reads none, sets none and sends its uploads without credentials, and the collector reads no cookie header),
authorization headers, the visitor's IP address, the address of the page the visitor came from (only its domain), the
id your site gives `window.cake.identify()` (only its hash), and anything the site stores in the visitor's browser.

With the dashboard at a web address, AgentCake doesn't keep the dashboard's password or the values of its login cookies
either. It keeps only their hashes ("Opening the dashboard at a web address", below).

## Where it goes, and what goes online

AgentCake does not collect usage data or telemetry.

What visitors' browsers send goes only to your own AgentCake: the address `cake.js` was loaded from. No third party
and no analytics service receives it, the makers of AgentCake included.

AgentCake doesn't send installation events, usage data, version checks, or crash reports. AgentCake also doesn't send
any data about your site or its visits.

While it runs, AgentCake connects to the internet only to send the registration below and to download its monthly
update. `agentcake lists update` and `agentcake doctor` connect to the internet only when you run them, as described
below. The registration is sent once, when you press "Register and continue".

The local page loads nothing from the internet (its fonts and icons are bundled).

With the dashboard at a web address, the dashboard, sessions, replays and settings also open at `dashboard_url`, with a
password ("Opening the dashboard at a web address", below). The data is stored only on your server. It travels over
HTTPS to your browser, through your own Caddy. A proxy in front of the dashboard's name, such as Cloudflare's, could
read it. On Cloudflare, set the dashboard's DNS record to **DNS only**. The dashboard's certificate makes its name
public. Expect strangers to find its login page.

The lists AgentCake names agents and published networks from come with each release. Once a month, AgentCake downloads
newer copies from the public sources in `agentcake/data/lists/sources.json`. These sources are GitHub files and the
lists of IP addresses and keys that operators publish. To download the lists at any other time, run
`agentcake lists update`.

On a server, AgentCake also downloads this month's city database from the DB-IP download link in
`agentcake/data/geo.json`. A visitor's location is looked up in that file on your server.

These downloads don't send any data about your site, its visits or your installation. To stop the monthly downloads,
turn off **Automatic updates** in Settings.

`agentcake ping` talks only to your own AgentCake on `127.0.0.1`. So does `agentcake doctor`, and once you have saved
your own site's address (`site_url`), it also opens that page of your site to check AgentCake's page script and token
there; the request carries test headers only, nothing about your visits.

On a server, `agentcake doctor` also connects to your AgentCake the same way that visitors' browsers do:

- Subdomain: Doctor looks up the subdomain's DNS record and downloads the page script from it over HTTPS. Doctor then
  sends an `OPTIONS` request and one test upload to the collect endpoint.
- Path of your own site: Doctor sends one test upload to `https://<site_domain><path_prefix>/collect`. This request goes
  through your site's load balancer or CDN.

The test upload contains sample data and doesn't count as a visit. These requests contain no visitor data and go only to
your AgentCake.

`agentcake logs import` sends your web server's page requests only to your own AgentCake ("Your web server's log",
above).

### Registration: once, when you first open the dashboard

AgentCake is an open-source project. We're looking for early users to help shape what we build next. That is why the
first time you open the dashboard, AgentCake asks you to register: with your e-mail address we can ask you for
feedback and tell you about product updates. You give your e-mail address (required) and your company (optional),
and there is a separate box for product updates: you get product update e-mails only if you tick it, and every one of
them lets you unsubscribe. The page says: "Only your registration details are sent to Tartini AI. AgentCake doesn't
send website traffic, session replays, or product usage telemetry." Next to the button, "View registration data"
shows exactly what will be sent. On the dashboard at a web address, while no account is set up, the same form also
creates the dashboard's account, with a password, and its button is "Create account". The account stays on your server
("Opening the dashboard at a web address", below): the password is never in what is sent.

- **What is sent**: your e-mail address, your company if you gave one, whether you ticked the product-updates box, and
  the version of the consent text you were shown. Nothing else: no installation id, no AgentCake version, no usage
  data, nothing of your website's traffic, no session replay, not your site's domain. As with any request on the
  internet, the receiving server sees the network address the request comes from.
- **When**: once, when you press "Register and continue" (or "Create account", once the account is set up). Nothing is
  sent before that, and nothing afterwards. That you
  registered, and the text that was sent, are kept in AgentCake's own database, once for each data folder, so that
  the settings page can show them.
- **Where**: to Tartini AI (tartini.ai), whose server records it in its log, kept for 30 days, and once a day sends
  that day's new registrations to admin@tartini.ai in one e-mail; it is not stored in a database. The address it is
  sent to is the `register_url` setting; the request carries the text "View registration data" shows, exactly, and a
  User-Agent of only the product's name.
- **What waits for it**: only the dashboard, on the local page or at its web address. The collecting of visits by
  `cake.js`, the command line and `agentcake doctor` all work without registering.
- **When it cannot be sent** (no internet connection, the address does not answer or does not accept it, or
  `register_url` is empty): the page says so and lets you in, and asks again the next time you open the dashboard.
  AgentCake never retries in the background and keeps nothing of it.
- **Seeing what you sent, and taking it back**: the settings page shows what you sent. To stop product updates, use
  the unsubscribe link in any of them; to have your registration deleted, write to admin@tartini.ai.
- **No switch**: no setting turns registration off (an empty `register_url` only means that nothing can be sent: the
  card still asks). AgentCake is open source: you may remove it from your own copy of the code.

The bundled BotD library would send a usage request of its own; that request is removed from AgentCake's copy
([`THIRD_PARTY.md`](THIRD_PARTY.md)).

## Opening the dashboard at a web address (optional)

By default, the dashboard opens only on your server, through an SSH tunnel. You can also open it at a web address of
your own, such as `https://agentcake.example.com`, with an email address and a password
([`SERVER.md`](SERVER.md#at-a-web-address)). This
section says what that adds. For your visitors, the page script, what it sends, and what it keeps in their browsers
stay the same, and they get no cookie. What changes is where their recorded visits can be opened. Anyone with the
password, or with a login that hasn't ended, can open them from the internet. They can also delete them, and change
the settings that decide what new recordings hold, such as **Mask elements**.

- **What is stored**: `cake.db` keeps these in tables of their own. The account's email address, which is its login
  name. The password's scrypt hash, with its salt and parameters, never the password. For each login, the SHA-256 of
  its cookie's value, never the value, with when it began and when it ends. The number of failed login attempts in a
  row since the last login, without any address.
- **The login cookie**: `__Host-agentcake_session`. Browsers send it only to the dashboard's own name, only over HTTPS.
  The page's scripts can't read it. A login ends after 14 days, when you log out, or when the password is set again on
  the server or changed in Settings in another browser.
- **Counting failed login attempts**: a wrong email address or password, and a wrong current password in Settings.
  AgentCake counts them for each IP address by the address's salted hash. It uses the salt of visitors' addresses,
  which it replaces every `ip_salt_days`. The count for each address stays in memory only, and a restart forgets it.
  Only the number of failed login attempts in a row, without any address, is kept in `cake.db`.
- **What the log says**: one line for each login, for each try to create the account on the dashboard's page, and for
  each try to change the password in Settings, with its time, its result, and the first 8 hexadecimal digits of the
  address's salted hash. One line when the password is set on the server, with its time and how many logins it ended.
  The log never holds the email address, the password, a cookie or its hash, a full address, the browser, or the pages
  opened. It goes where AgentCake's output goes: the system's journal, `docker logs`,
  or `cake.log` when AgentCake was started with `agentcake start`.
- **Who can see what**: anyone with the password, or with a login that hasn't ended, sees all that the local page shows.
  They can also change settings, such as **Mask elements**, and delete data. Replays show what your pages showed, such
  as names and addresses on an order page. To hide those parts in new recordings, use **Mask elements** in Settings.
  Page addresses keep their query strings. Use a password that you don't use anywhere else.
- **Ending every login**: set the password again on the server. Changing it in Settings ends every login except
  yours.
- **Turning it off**: empty `dashboard_listen` and `dashboard_url`, and restart AgentCake. This deletes the account
  (its email address and the password's hash) and every login. To stop Caddy answering the dashboard's name, also
  turn off its block in the Caddyfile ([`SERVER.md`](SERVER.md#at-a-web-address)).

The template for your visitors' privacy notice
([`docs/privacy-notice-template.md`](docs/privacy-notice-template.md)) doesn't change.

## Consent

The site decides when a visit may be recorded. Either:

1. add the `cake.js` line only after the visitor agreed; or
2. add it with `data-consent="required"` and call `window.cake.start()` once they agree. Until then the script does
   nothing at all: no listener, no storage, no request.

When the visitor says no, call `window.cake.stop()`: from then on nothing is recorded or sent from that page, what had
not been sent yet is dropped, and the session ids, the visitor id and its identify hash are deleted from the browser. Consent code that may run before `cake.js` has loaded can
queue the call: `window.cake = window.cake || []; window.cake.push('start')` (or `'stop'`).

What was recorded before a refusal stays in AgentCake: the script sends nothing after `stop()`, so AgentCake is not
told about the refusal. To delete that visit too, your consent code can read the session id (`localStorage` key
`cake_bsid`, which the site's tabs share) or the tab's session id (`sessionStorage` key `cake_sid`) before it calls
`window.cake.stop()` and hand it to your server, which runs `agentcake delete --visitor <that id>` (below). Either id
deletes the whole session, every tab of it. A session that ended more than 30 minutes earlier had an id of its own.

## What the script keeps in the visitor's browser

In `sessionStorage`, which ends with the browser tab: `cake_sid` (the tab session's id, random: the tab's part of the
session; a new one after 30 minutes without activity in the tab, after 24 hours, when the browser's session below
changes, and in a tab that is a copy of another),
`cake_clock` (when that session began, when it last saw activity, and which browser session it belongs to), `cake_wid`
(the tab's id, random, which tells the tabs of one session apart; a new one when the tab begins the browser's next
session, or is a copy of another tab), `cake_wopen` (a random value the open page puts there and removes when it is
left: a duplicated tab, which gets a copy of this storage, finds it and takes ids of its own), `cake_pn` (the number of
pages seen in the tab session), `cake_frames` (a once-per-tab-session check is done) and `cake_pending` (uploads
waiting to be sent again).

In `localStorage`, three keys. `cake_vid`: the visitor id (random), when it was last used and, after your site called
`window.cake.identify()`, the identify hash. It is replaced by a new one, without the hash, once a year has passed
without a page view on your site, and when your site calls `window.cake.reset()`. AgentCake uses it to count visitors
(Visitors on the dashboard), and to join into one session the tabs of a script that sends no browser session id.
`cake_bsid`: the browser's session id (random), which every tab of your site in that browser shares, so that a visit
that goes on in another tab counts as one session; a new one once no tab has seen activity for 30 minutes, after 24
hours, and when your site calls `window.cake.reset()`; once removed (`window.cake.stop()` in one tab), no other tab
writes it back. `cake_bclock`: when that session began and when a tab last saw activity in it. None of them is a cookie
or is ever sent to your site's server. Where the browser takes no writes into `localStorage` but does into
`sessionStorage` (a full quota), `cake_bsid` and `cake_bclock` are kept in `sessionStorage` instead, for that tab alone;
where it refuses both, they live only as long as the page.

No cookies. `window.cake.stop()` removes all of them.

## Counting a signed-in visitor once

Without it, every browser is a visitor of its own: one person who visits your site on a laptop and a phone counts
twice. A site with sign-in can tell AgentCake which visits belong to the same signed-in visitor:

```js
// after a visitor signs in, with your own id for them
window.cake.identify(user.id)
// when they sign out
window.cake.reset()
```

Code that may run before `cake.js` has loaded can queue the calls: `window.cake = window.cake || [];
window.cake.push(['identify', user.id])` (or `'reset'`). Calling `identify()` is your site's choice; nothing calls it
for you.

- **What is sent**: the visitor's browser makes the SHA-256 hash of your site key, a colon and the id (with the
  browser's SubtleCrypto, so only on https pages and on localhost; elsewhere `identify()` does nothing) and sends only
  the hash. The id never leaves the browser, and AgentCake keeps only the hash, with each session that carried it.
  AgentCake accepts nothing else in its place: a value that is not a SHA-256 hash in hexadecimal is dropped.
- **What it is used for**: only to count visitors. A session counts as the visitor whose hash it carried, or whose hash
  its browser's visitor id was first sent with, sessions from before the sign-in included, so a visitor who signs in on
  two browsers counts once. `window.cake.reset()` deletes the hash from the browser and starts a new visitor id and a
  new session, so the next person who signs in on a shared computer counts as another visitor. The dashboard shows no
  hash and no id, and AgentCake keeps no profile of a visitor.
- **What it is not**: anonymous. A hash can't be turned back into the id, but your site key is in your pages, so
  anyone who knows an id, or can guess it, can make the same hash and compare. Your site, which knows its visitors'
  ids, can find a signed-in visitor's sessions that way, and so could anyone who got a copy of AgentCake's data folder,
  for ids that are easy to guess. Pass an internal id that is hard to guess: not an e-mail address, not a name, not a
  number that counts up. Mention it in your privacy notice ([`docs/privacy-notice-template.md`](docs/privacy-notice-template.md)).
- **Deleting**: deleting a session, on its replay page or with `agentcake delete` (below), deletes the copy of the hash
  kept with it. Sessions that remain keep their own copies.

## Where it is stored, and for how long

On the computer or server AgentCake runs on, in its data folder: `~/.cake`, or `$CAKE_HOME` (`/var/lib/cake` on a
server set up as [`SERVER.md`](SERVER.md) says).

| File | What it holds |
|---|---|
| `cake.db` (with `cake.db-wal`, `cake.db-shm`) | visits, uploads' headers, classifications, the server middleware's tokens, the index of the replay chunks, with the dashboard at a web address its account's email address and the hash of its password, the hash, start time and end time of each login, and the number of failed login attempts in a row, and, after you delete sessions, the ids of those sessions and their tab sessions until AgentCake has removed those sessions from `backups/` and the lines that name them from `cake.log` |
| `replays/` | replays, raw input and browser signals as compressed chunks |
| `backups/` | copies of `cake.db`: the one `agentcake migrate` makes before it changes anything, and the one AgentCake makes after an upgrade from a version before 0.6.2, before it joins older sessions' tabs into sessions |
| `srv_secret` | the secret shared with your site's server (only after `agentcake secret init`), readable by its owner only |
| `cake.log`, `cake.pid` | only when started with `agentcake start`; a service logs to the system's journal instead |
| `config.json`, `config.lock` | `config.json` holds the settings. `config.lock` prevents two changes to the settings from overwriting each other. |
| `owner.lock` | the process id of the AgentCake process that uses the data folder: the server, or a command that writes the folder itself. It keeps two processes from writing the data at the same time. |
| `lists/` | This folder holds the lists that AgentCake downloads once a month or when you run `agentcake lists update`. |
| `geo/` | On a server, this folder holds the IP to City Lite database from DB-IP and its notice file. AgentCake downloads these files once a month or when you run `agentcake lists update`. The database contains only IP address ranges and their locations. |
| `updates.json`, `updates.lock` | `updates.json` records when the lists and the city database were last updated, whether the update succeeded, and any error. `updates.lock` prevents two updates from running at the same time. |

Everything is kept until you delete it. You can choose to delete sessions older than 30 or 90 days (`retention_days`):
a session goes whole, with all its tabs, once its last tab is that old. The copies in `backups/` are not deleted by
age or by the disk budget: delete them once you no longer need them.
When less than 10% of the disk budget (`budget_mb`) is left and `auto_free` is on (the default), AgentCake deletes
sessions' replays, oldest first, across all kinds of session, until it is back under 90% of the budget; a replay still
being recorded waits until its tab is quiet. When the disk itself has less than `disk_min_free_mb` free (10 GB by
default), AgentCake deletes nothing and records new sessions without their replays until there is room.
In both cases AgentCake keeps the sessions, with their classifications and timelines, and the recorded input and browser
signals they were judged from. The budget removes older page replays, and when the disk is low on free space, page
replays aren't saved (SERVER.md, "Disk budget"). Deleting a session (below) removes it, with all of these.

## Deleting

One session, everywhere in the data folder: choose **Delete session** on its replay page and confirm. Or use the
command, first with `--dry-run` to see what it would delete:

```sh
agentcake delete --session <id> --dry-run   # first see what would go
agentcake delete --session <id>             # <id>: the Session ID shown on the session's replay page
agentcake delete --visitor <session id>     # an id the visitor's browser keeps (cake_bsid, or a tab's cake_sid)
```

A session goes whole: the id of any of its tab sessions deletes every tab of it. The command also deletes the later
sessions of the tab whose id you give, which AgentCake recorded when an older page script kept using that id after 30
minutes without activity or after 24 hours. **Delete session** on a session's replay page deletes that session, every
tab of it, and nothing more: a later session of the same tab stays. `--session` and `--visitor` take the same ids and
delete the same sessions. Give either several times to delete several sessions.
It works while AgentCake runs, with no need to stop it: the command asks the running AgentCake, on `127.0.0.1` only,
to do the deleting. On a server, use the `agentcake` alias for your setup option, as described in `SERVER.md`. With Docker
Compose, run `docker compose exec agentcake python3 -I -m agentcake delete --session <id>` in the release folder.

What goes:

- every row of the session, all its tabs, in every table of `cake.db`, and the database file is rewritten so that no
  copy of a deleted row is left in its free space or its write-ahead log;
- its replay, raw input and signal chunks: their bytes are overwritten with zeros at once, and so are the older copies
  the chunk files still hold (a replay removed to make room, the 10-second pieces AgentCake recompresses into one at
  night, an upload that failed or was cut off halfway). The space comes back the way it does for any removed replay (a
  chunk file with nothing left in it is deleted, a mostly empty one rewritten);
- its rows in the backups that `agentcake migrate` and the upgrade to 0.6.2 made in `backups/`;
- the lines of `cake.log` that name it.

If AgentCake can't finish cleaning the database, a backup or `cake.log`, for example because another program has one
open, the page warns that some data may remain and the command names the file. A file in `backups/` that AgentCake
can't open, or `backups/` itself when it can't read it, counts as a backup it couldn't clean. To finish, run the same
deletion again: choose **Delete session** again before you leave the replay page, choose **Delete all data** again, or
do what the command says and run it again. Once you have left the replay page, `agentcake delete --session <id>` with
the Session ID it showed finishes that deletion and deletes nothing more: a later session of the same tab still stays.
Until the database and the backups are rewritten and the backups and `cake.log` are clean, `cake.db` keeps the ids of
what was deleted in a list of its own, which holds nothing else of it.

What it cannot reach: copies outside the data folder. Delete the session from your own backups and snapshots too, or
let them expire. The system's journal and `docker logs` keep what AgentCake printed; it prints no visit data, only,
rarely, a session id in an error message. A session still going on when you delete it (the visitor still on the
site, in any tab) is recorded again from its next upload: delete once the visitor has left, or after your site called
`window.cake.stop()`.

On a copy-on-write file system (APFS on a Mac, Btrfs, ZFS) and on an SSD, zeros and rewritten files go to new blocks
of the disk. They remove the bytes from AgentCake's files, and the disk's old blocks keep them until the system reuses
those blocks.

**Delete all data** doesn't delete the dashboard's password, its account's email address or its logins: they are
yours, not a visitor's. To delete
them, turn off the dashboard at a web address ("Opening the dashboard at a web address", above).

Everything at once: stop AgentCake (`agentcake stop`, or stop the service) and delete its data folder.

## Checking

In a checkout of AgentCake's repository, `python3 -I tools/privacy_scan.py <data folder> --canary <text>` reads
every table, every replay chunk (decompressed), every log and every JSON file in the folder, and reports how many IP
addresses, card numbers, e-mail addresses, cookies, authorization headers, key names, private keys, copies of
`srv_secret` and copies of the text you typed into a test visit it found, and where. It prints only counts and places,
never what it found.

To check the dashboard's password, set a test password that you won't keep, and log in with it once. Then pass it as
`--canary` too. The scan must find no copy of it in the data folder. Then set your real password. The account's email
address is kept in `cake.db` on purpose, so the scan leaves that one cell out and lists it under what it skipped.

## For site owners

You decide whether and when your visitors are recorded, and you tell them. The template in
[`docs/privacy-notice-template.md`](docs/privacy-notice-template.md) is a starting point for the part of your privacy
notice about AgentCake. It is not legal advice: what you must tell your visitors, and whether you need their consent
first, depends on where you and they are.
