# OPERATOR

**List the jobs you do by hand. Hand off the boring bits.**

OPERATOR is an open-source app for running a modern e-commerce business. You map a job you do, step by step, and
OPERATOR runs it: models write and look things up, code works out the numbers, tools draft the changes, and you stay on
the steps that need you. Nothing leaves the business until a person approves it, or until you say a step has earned it.

## A job is a map of steps

| Who does a step | What it does |
| --- | --- |
| **A model** | Writes or reads with your connected tools. Claude, OpenAI, Gemini, Grok or any model through the AI Gateway. |
| **A tool action** | Drafts one change (product copy, an email campaign, a refund, an ad pause...) as an approval card. |
| **Code** | Works out a number from earlier steps. No model ever does the maths. |
| **You** | Tick it done, pick a choice, type a number or a short note. |
| **Pictures, video, compare** | Make a picture or a short clip on your own key, or run two models side by side and pick one. |
| **A Claude task** | Hands the step to one of your own Claude scheduled tasks and waits for its result. |

- **Make a job** by talking it through with OPERATOR, from the job library (built-in and community jobs), or from a blank
  map.
- **Practice run** tries the whole job with every action as a preview. **Preflight** checks every key and tool before a
  real run starts.
- **Done is checked in code.** A step that isn't done runs once more, then stops as Blocked with the reason and a Run
  again button. The rest of the job carries on.
- **Steps earn trust.** Every action starts at Ask me (an approval card in the Inbox). After 28 of its last 30 cards go
  through unedited, OPERATOR suggests Allow; only you switch it. A step that runs clean 10 times in a row can become a
  named teammate you reuse in other jobs.
- **Home is the Overview**: every department's jobs as squares, one per step, showing who does each step and where it
  stands right now.

## What it connects to

Shopify, Klaviyo, Mailchimp, Gmail, Google Calendar, Google Analytics, Notion, Mercury, Stripe, QuickBooks, Square,
WooCommerce, HubSpot, Meta Ads, GitHub, a web Browser, and your own MCP servers. Every connection is an MCP server with
a profile in code: the exact scopes it asks for and each tool it may use. Your keys stay in a per-business vault.

## Safe by design

- Sending, paying and posting happen only through the tool gateway (`core/gateway`), inside caps written in code.
- Some things are never suggested for Allow: a first email to a stranger, a refund, a discount code, a stock change.
- Web pages, emails and tool replies are data. They never pick a recipient, link, product or category.
- Every run is logged. Every business sees only its own rows.

The full rules are in `CLAUDE.md` ("Hard rules"). A pull request can't loosen them without a maintainer's review
(`.github/CODEOWNERS`).

## Free and open source

OPERATOR charges nobody. There is no plan and no credits: every model runs on your own keys.

## Run it

- **Self-host:** `docker compose up` runs the app, its scheduler and the migrations against a Supabase project
  (Supabase's open-source stack or Supabase Cloud). See `docs/self-host.md`.
- **Develop:** `npm install`, `cp .env.example .env.local` and fill it in, `npm run schemas` once, then `npm run dev`.
  The first person to sign in with `OPERATOR_OWNER_EMAIL` becomes the owner.

## Layout

```
app/(room)/          the app: Overview, jobs, Inbox, Team, Handbook, Skills, Connections, Activity, Settings
app/api/             the scheduler (/api/dispatch), the work queue (/api/jobs), live event hooks, OPERATOR's MCP server
core/                jobs (core/jobmaps.ts), the runner, the tool gateway, trust levels, tenancy, the vault, skills
dashboard/           server actions (each checks the member's role) and components
integrations/        mcp.ts (the one MCP client) and our own MCP servers, one file per service
skills/              built-in skills
supabase/migrations/ the schema
```

Community jobs and skills live in [Operator-A/packs](https://github.com/Operator-A/packs).

## Docs

Start with `docs/job-maps.md` (jobs) and `docs/overview.md` (Home). `docs/` also covers the Inbox and trust levels,
every connection, the Browser, the handbook, skills, teammates and learning, OPERATOR's MCP server, tenancy and
self-hosting.

## Checks

```bash
npm run check       # typecheck, lint, GraphQL validation (run npm run schemas once first)
npm run check:all   # every check:* script: the hard rules, tenancy, roles, the gateway...
npm run build
```

## License

AGPL-3.0 (`LICENSE`), all of it. Contributions need the CLA (`CONTRIBUTING.md`, `CLA.md`).

## Support OPERATOR

OPERATOR is free and open source. If it helps you, please
[star it on GitHub](https://github.com/Operator-A/Operator) so others find it, or
[buy me a coffee](https://buymeacoffee.com/operatorintelligence) to help keep it going.
