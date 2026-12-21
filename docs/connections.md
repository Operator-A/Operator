# Connections at a glance

Decided 2026-12-05: each connection shows what it can do, and who may do it, at a glance, the way Claude's connector
screen does. No walls of text.

## Slice 1: a page per connection, every tool listed (built)

- **Grid** (`app/(room)/connections/page.tsx`): a tile opens the connection's own page. Old `?c=<connection or sign-in>`
  links redirect there (to Sign-ins when they name a sign-in or carry a note). Custom servers still open beside the
  grid (`?s=`) until slice 3.
- **Page** (`app/(room)/connections/[id]/page.tsx`, `dashboard/components/connectionPage.tsx`): header with the
  connection's one line (`Connection.does`) and status, a glance strip (write tools, read-only tools, the limit that
  always holds: `Connection.floor`), and two tabs.
  - **Tools**: every tool its sign-ins' profiles name (`core/mcp-rules.ts`), write tools first, then reports code
    writes, then read-only tools. Each row: plain name, the server's own tool name, one line, its state and who has
    it. A row opens (a plain `<details>`) to the agent tools it is given through and each agent's use. Then "Not built
    yet, or never" (`Connection.never`). A connection with no sign-in lists its catalog tools.
  - **Sign-ins** (`?tab=signins`, `dashboard/components/connectionSignIns.tsx`, slice 3): one row per sign-in with
    an eye (reads) or a hand (changes), its name, its job (`McpServer.job`, at most 90 characters), the scope names it
    asks for as chips (`scopeChips`) and what they reach in words (`scopeWords`, at most 60), its status word, and one
    button (Connect or Sign in again). Replace key and Disconnect sit behind the row's `···` menu; "Reaches <account>"
    shows which account it reached. Then Settings (Meta ad accounts and cost targets, Analytics property, Klaviyo list,
    GitHub repos, setup check), "How it's limited" (at most four lines from `limitLines`: whose server, the vault, and
    any `limitNote` where a service offers nothing narrower), and one folded History of every sign-in (`mergedLog`). A connected sign-in also shows how often its key was opened today and by what (docs/tenancy.md, "Key use").
    One banner when the vault key is missing or sign-ins are locked with an older one. GitHub uses the same rows.
    Streams in behind a skeleton.
- **Text and ties** (`core/connection-tools-rules.ts`, pure): `SERVER_TOOL_TEXT` gives every profile tool a label, a
  line of at most 70 characters, and `by`, the catalog tools that call it, or `code` when only OPERATOR calls it (a
  picker, a check). A write tool's agent tool comes from its gateway action type (a catalog tool's `becomes`).
- **States** (read only in slice 1): a read tool is Allow for the agents whose saved setup has a tool in `by`; a write
  tool shows each agent's level as the gateway runs it today (Draft is Ask me, Act with undo is Allow with undo, Act is
  Allow; a type never promoted always asks); a report is After a run; OPERATOR's own tools say OPERATOR only.
- **Catalog rows** (`Connection.toolRows: "catalog"`, decided 2026-12-11): Web signs in with the Browser key
  (`docs/browser.md`) but its Tools tab lists its catalog tools (Look at web pages, Read a web page, Web search), since
  search and fetch run on Claude's side and the Browser server's three tools all serve Look.
- **Hosted servers** (Klaviyo, Mercury; slice 4b, decided 2026-12-05, `core/hosted-tool-rules.ts`): the tool check
  (`toolCheck`, on every sign-in and at most every 6 hours) saves the server's whole list (`mcp_connections.tools_listed`).
  The Tools tab lists every tool the profile doesn't name under **Off**, five shown and "Show all N", read-only ones
  first. The owner may **Turn on** one the server marks read-only, with plain inputs (`hostedToolUse`, owner only,
  Controls on, Audit `hosted_tool_on`); it is saved in `tools_on` with the fingerprint it was turned on with and shows
  under Read-only tools, where it is given to agents like any read tool (Off / Allow per agent). An agent gets it as
  `h_<server>__<tool>` (`core/tools/custom.ts` `hostedDefs`), in the runner's custom group: call limits, inputs checked
  in code, the reply untrusted text. The tool check turns off one that is gone, changed or no longer read-only, and
  logs it; `callHostedTool` checks again right before each call. Only read sign-ins with no write tools qualify: a
  write sign-in's (Mercury's `transactions:update` one) other tools are never offered. Until the migration
  `20270123090000_hosted_tools.sql` is applied, the page shows the old one-line note and nothing can be turned on.

An open row lists the saved jobs' steps that use the tool (`toolStepUses` in `core/jobmaps.ts`; agents are gone since
2026-12-12): a read shows "Reads it"; a write shows the step's Ask me / Allow, the job page's own control
(`setJobStepLevel`). A step picks its tools in the job editor, which lists every tool a connection has, as this tab does
(2026-12-14): its reads and writes, a hosted server's own read-only tools that are off (the owner may turn one on right
there, `hostedToolUse`), a server you added's tools that are off, and the writes no step may pick, with why. The grid's
tiles say how many jobs use each connection. The gateway's floor holds at every level. See `docs/trust.md`.

Tests: `npm run check:conn-glance` (every profile tool has text and ties, every write resolves to an action, every
agent tool on a sign-in shows somewhere, row states, links, the old pane and prose gone, and every sign-in's job,
scope words, chips, states, limit lines and merged history).

## The grid (slice 5)

`app/(room)/connections/page.tsx`, to the mockup's grid board (`dashboard/components/connGrid.tsx`):

- A legend (Reads, Asks you first, Never), then a tile per connection: mark, one line, a status dot, chips counted
  by `tileChips` (`dashboard/connections.ts`) from the same rows as its Tools tab (reads, asks first, hands you),
  and the agents that hold any of its tools.
- **Built in** and **Your servers** use the same tiles. A server you added opens `/connections/<c_id>` (the same page
  frame, its own controls), and the add form is `/connections/add` (`?known=<key>` from Find a tool).
- **AI models**: Claude, AI Gateway, Other models and Live events are small tiles (`dashboard/ai-kinds.ts`); each opens
  `/connections/ai/<kind>`, with the card that sat under the grid (`dashboard/components/aiCards.tsx`). The row's states
  read services, so it streams in behind plain tiles.
- The rules in code are one dark line that opens the list. Supabase and the token vault moved to Settings › System.
- Old links still land: `?c=` on a connection's page, `?s=<id>` and `?s=new` on a server's page and the add form,
  `?claude=` on the Claude page.

Tests: `check:conn-glance` (chips match the Tools tab rows, the removed cards and pane are gone, old links redirect,
the pages exist, System holds the database and vault), `check:speed`, `check:settings-sections`.

All five slices are built.
