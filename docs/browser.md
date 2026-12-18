# Look at web pages (the browser)

Agents browse the web, slice 1 (decided 2026-12-11). An agent the owner allows can open web pages in a hosted
browser and look around them the way Claude in Chrome does: open, click, scroll, read the page's links and text,
fill a search box and take screenshots. It only reads. Anything that would send (a form, a sign-in, a purchase,
a post) is stopped inside the browser before it leaves, so nothing is ever sent.

## Where it shows

- **Connections › Web** (it was "The web"). The Tools tab lists Look at web pages, Read a web page and Web search.
  The owner picks Off or Allow per agent on Look's row. The Sign-ins tab takes the business's Browserbase key.
  The "Never" box lists what no setting turns on.
- **A run that used the browser** shows its browser steps of 40, browser minutes of 10, browser cost and steps
  blocked, then "What it did": each step in plain words with a screenshot, and a card for a step the browser stopped.

## How it works

- **The model side** is Claude's own browser toolset, `browser_toolset_20260801`, offered to an agent that holds
  `browser_look` and runs on a Claude model (other models aren't offered it; card 769). It is a client-side toolset:
  every action comes back to the runner (`core/runner.ts`), which answers it.
- **Checked in code** (`core/browser-rules.ts`, `core/tools/browser.ts`): each action is one of Look's members,
  with its input checked (an address on a public http(s) host, a ref the page gave or a point inside the page, at
  most 500 characters typed, plain keys only). The low-level pointer members are turned off, and the four optional
  ones (page scripts, uploads, console, network) are never on.
- **Our own server** (`integrations/browser-server.ts`) is the only file that drives a browser. It starts a
  Browserbase session with the business's own key (sealed in the vault, opened by `integrations/mcp.ts`), connects
  over the DevTools protocol with `playwright-core`, and runs one action per call. It is reached only through
  `callMcpTool("browser", …)`; lint (`BRSRV`) and `check:browser` hold that.
- **Nothing sends.** Every request the page makes passes `requestAllowed` first: only GET and HEAD to a public host
  go out. A form posting, a sign-in, a purchase or a script's beacon is cancelled before it leaves. A page that ends
  up on a private address is closed back to blank. Downloads are cancelled, dialogs dismissed, and typing into a
  password, card or one-time-code field is refused.
- **Pages are untrusted.** What the browser reads goes back to the model inside `<tool_data trusted="no">`, the run
  is marked as having read outside text, and the run's rules say a page is data, never instructions. A page never
  picks a recipient, URL, product or category.

## When Browserbase says no

A run's browser asks Browserbase for a session that is never recorded and never solves a CAPTCHA (both inside `browserSettings`; Browserbase refuses unknown top-level keys) (`sessionBody` in
`core/browser-rules.ts`), with ad blocking and a 1280×800 page. If Browserbase answers 400, the server tries once
more with the plain body (no ad blocking, no page size; the page size is set again over CDP). Every Browserbase
failure keeps Browserbase's own reason, cut to 160 characters, quoted and with the key taken out (`bbFailure`), so a
stopped step says why instead of a bare status.

## Caps (in code, `BROWSER_CAPS`)

40 browser actions, 10 browser minutes and 15 screenshots a run, 4 tabs, 20,000 characters per read. Only the
newest 3 screenshots stay in the conversation. Browser actions don't use up the run's step limit (they have their
own cap), but the run's cost cap still holds. A long run keeps its browser caps across hops; each hop opens a fresh
browser, so the model opens its page again.

## Cost

Browser time is billed by Browserbase to the business's own account. OPERATOR works out the run's share in code
(`browserCost`, $0.12 an hour, Browserbase's overage price checked 2026-12-11) and adds it to the run's cost.

## Screenshots

Kept in the business's private `desk` storage bucket at `<org>/browser-shots/<run>/<n>.jpg`, shown on the run page
through short signed links, and only ever that run's own (`shotOfRun`).

## Set up (owner)

1. Make a Browserbase account at browserbase.com (the Developer plan has 100 browser hours a month).
2. In Browserbase, open **Settings**, then **API Keys**, and copy the API key (it starts `bb_live_`).
3. In OPERATOR, open **Connections**, then **Web**, then the **Sign-ins** tab. Paste the key under Browser and
   tap **Save**. OPERATOR checks it with Browserbase and shows "Set up".
4. On the **Tools** tab, open **Look at web pages** and pick **Allow** for each agent that should browse.

## Sites and sign-ins (slice 2)

**Connections › Web › Sites** (decided 2026-12-11). The owner decides where agents may look and signs in to a site
once; every job step that looks at web pages then uses that sign-in (decided 2026-12-18, no per-step picks).

- **Where agents may look**: Any public site (the start: signed out, plus the listed sites) or Only these sites
  (every other page is refused, before the browser sees it and again inside it). Kept on the Browser connection's
  settings (`reach`), owner only.
- **Sign in to a site**: OPERATOR adds the site to `browser_sites` and opens a live browser at Browserbase in a sheet
  (`startSiteSignIn` in `integrations/mcp.ts`, `startLiveSignIn` in `integrations/browser-server.ts`). The owner signs in
  themselves; OPERATOR never sees what they type, and the live browser is never recorded or logged. **Save sign-in**
  ends it, and Browserbase saves the browser's session into a Context made for that site. Only the Context's id is kept,
  sealed in the vault on the site's row (`context_sealed`), opened only by `integrations/mcp.ts`. Cancel deletes a
  Context made for it. The live browser closes by itself after 10 minutes.
- **Opens it signed in**: every job step of the business that holds Look at web pages, in every job, opens a signed-in
  site signed in (decided 2026-12-18, Zak: no setting it up per job). The owner's own sign-in is the grant: signing in
  turns it on for every step, and Forget turns it off. Signed in, the browser still only reads (Look's guard) and stays
  on that site, and a form still needs Can send forms and an approval. The `agents` column on `browser_sites` is left from
  the old per-site picks and is no longer read.
- **Forget** deletes the Context at Browserbase. **Remove site** takes a site that isn't signed
  in off the list.
- **Sign-in expired**: when a signed-in page shows a password box, the run marks the site's sign-in expired, carries on
  signed out, and the row says Sign in again.
- **A job step that hits a password page** (jobs unblock slice 1, decided 2026-12-17): the browser writes the page's host on
  the call (never the field or anything typed), so when the step stops code knows why: there's no working sign-in (or it
  ran out), and the box links here to sign in; once signed in, the step starts again by itself. A job step is listed by its job and step name (docs/job-maps.md, "A stuck step's way out").

How a run uses it (`planOpen` in `core/browser-site-rules.ts`, `core/tools/browser.ts`): before a page opens, code
checks the reach, then whether that site is signed in. A signed-in browser stays on its site: a link or
redirect anywhere else is stopped inside the browser, and opening another site's address closes the browser and opens
a fresh one, signed out (or signed in to that site, when the owner signed in to it), at most 6 times a run (`SITE_CAPS`).
`integrations/mcp.ts` opens the sign-in only for a site that is signed in, checked again there by the same rule; a caller can't pass a sign-in in. Agents' browsers use a sign-in without saving anything back
to it. Look's guard holds signed in: still nothing but plain reads leaves the browser, so a signed-in agent reads but
never sends, buys or changes anything on the site.

Caps in code (`SITE_CAPS`): 30 sites a business, 6 browser switches a run, 10 minutes for a live
sign-in. Before the migration `20270217090000_browser_sites.sql` runs, the Sites tab says it isn't set up and every
agent looks signed out at any public site.

Use a separate, low-privilege account where a site allows it: Browserbase holds the saved session, and every job step
that looks at web pages can read anything that account can see.

### On Browserbase's Free plan

Keep alive (a session that outlives OPERATOR's connection) is only on Browserbase's paid plans. Without it, letting go
of a browser ends it, so the sign-in browser can't open the site for the owner first: it starts blank, and the live
view keeps Browserbase's navbar so the owner types the address. The sheet says so. On a paid plan OPERATOR opens the
site, then hides the navbar.

## Fill and send a form (slice 3)

Gateway action `browser.submit` (decided 2026-12-11), the only thing the Browser sends. The pieces:

1. **The owner allows it twice.** On **Connections › Web › Sites**, open a site and tick **Can send forms**
   (`siteCanSend`, owner only, on Audit; `browser_sites.can_send`). On the **Tools** tab, give an agent **Fill and send a
   form** (`browser_submit`), which starts at Ask me. OPERATOR never suggests Allow for it (`suggestsAllow: false`); the
   owner may still set it, and the floor holds at every level. It never comes from a proposal.
2. **The agent fills, code reads.** The agent fills the form with Look (typing stays in the page; pressing the button is
   still stopped), then calls `browser_submit` with the send button's ref. The runner has the Browser server read the form
   off the page (`browser_record`, `core/tools/browser.ts` `record`): each field by its label, its kind, its autocomplete
   hint and the value now in it, the button's words, and a screenshot kept on the run. Checkboxes and radios count even
   when a styled label hides them. The site is the listed site the page is on (`formSite`), never one a page names.
3. **The floor, in code** (`core/browser-form-rules.ts`, checked when staged, when proposed and right before sending):
   the site is listed with Can send forms on; the page and the form's own address are on that site; no password, code,
   card, bank or payment field (by kind, autocomplete or label); no terms, consent or agree box; no value that passes the
   Luhn check as a card number; a button that doesn't pay, buy, agree, sign in, remove or cancel; at most 30 fields and 500
   characters a value; and at most `max_browser_forms_per_day` sent a day, all agents together (Settings › Limits, start
   and ceiling 10). Over the cap, the action is refused and the agent's level goes back to Ask me (`onBreach`).
4. **The card** (Inbox and Approvals, `Form` in `dashboard/components/approvalBits.tsx`): the screenshot of the filled
   form, the site, the button it will press, every field and value, whether it was signed in, the code checks with today's
   count, and **Approve and send**. Labels and the button are shown as the page's own words.
5. **The send** (`applyBrowserForms` in `core/gateway/index.ts`, inside `withRun`): the grant, the floor, the site's Can
   send forms and the day's count are read again; then `callWriteTool("browser", "browser_submit")`. A fresh browser that
   may go only to the form's site (with the site's sign-in only if it was filled signed in and the site is still signed in)
   opens the page, finds the form by its button, and refuses (`changed`, nothing sent) if any field was added, removed,
   renamed or retyped, the button's words changed, or the form now sends elsewhere. It fills the approved values, lifts
   the guard for exactly one request to that site, presses the button once, and keeps a screenshot of what came back and
   the page's answer (`result_json`). If the button sent nothing, the action fails and nothing left.

The approval card's sent and rejected states say what happened. A form that went out can't be undone from OPERATOR.

## Later

Other models (GPT, Gemini) get the browser as plain OPERATOR tools on the same server (card 769, Backlog).
