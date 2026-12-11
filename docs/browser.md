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
once, for the agents they pick.

- **Where agents may look**: Any public site (the start: signed out, plus the listed sites) or Only these sites
  (every other page is refused, before the browser sees it and again inside it). Kept on the Browser connection's
  settings (`reach`), owner only.
- **Sign in to a site**: OPERATOR adds the site to `browser_sites` and opens a live browser at Browserbase in a sheet
  (`startSiteSignIn` in `integrations/mcp.ts`, `startLiveSignIn` in `integrations/browser-server.ts`). The owner signs in
  themselves; OPERATOR never sees what they type, and the live browser is never recorded or logged. **Save sign-in**
  ends it, and Browserbase saves the browser's session into a Context made for that site. Only the Context's id is kept,
  sealed in the vault on the site's row (`context_sealed`), opened only by `integrations/mcp.ts`. Cancel deletes a
  Context made for it. The live browser closes by itself after 10 minutes.
- **Agents with the sign-in**: per site, the owner picks which agents (among those holding Look at web pages) open it
  signed in. Everyone else opens it signed out.
- **Forget** deletes the Context at Browserbase and clears the picks. **Remove site** takes a site that isn't signed
  in off the list.
- **Sign-in expired**: when a signed-in page shows a password box, the run marks the site's sign-in expired, carries on
  signed out, and the row says Sign in again.

How a run uses it (`planOpen` in `core/browser-site-rules.ts`, `core/tools/browser.ts`): before a page opens, code
checks the reach, then whether this agent opens that site signed in. A signed-in browser stays on its site: a link or
redirect anywhere else is stopped inside the browser, and opening another site's address closes the browser and opens
a fresh one, signed out (or signed in to that site, for a picked agent), at most 6 times a run (`SITE_CAPS`).
`integrations/mcp.ts` opens the sign-in only for a site that is signed in and lists the run's agent, checked again
there by the same rule; a caller can't pass a sign-in in. Agents' browsers use a sign-in without saving anything back
to it. Look's guard holds signed in: still nothing but plain reads leaves the browser, so a signed-in agent reads but
never sends, buys or changes anything on the site.

Caps in code (`SITE_CAPS`): 30 sites a business, 20 agents a site, 6 browser switches a run, 10 minutes for a live
sign-in. Before the migration `20270217090000_browser_sites.sql` runs, the Sites tab says it isn't set up and every
agent looks signed out at any public site.

Use a separate, low-privilege account where a site allows it: Browserbase holds the saved session, and a picked agent
can read anything that account can see.

## Later slices

Slice 3: fill and send a form as a gateway action that always asks first, on a site the owner marks Can send forms,
which needs its own yes.
