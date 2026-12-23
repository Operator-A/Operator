# The problems feed

Decided 2026-12-16. OPERATOR is pushed hard while it is tested, and things break: a job step gets stuck, a run fails, an
approved card is refused. The problems feed is one list of everything that stopped work in a business, grouped by cause,
so it can be filed and fixed without the owner relaying each one. It is read from outside the app through OPERATOR's own
MCP server (`list_problems`, `docs/operator-mcp.md`). In the app, the Ops check on Activity stays the place to look
(`docs/ops.md`); the feed adds no screen.

It is code only: no model, no agent, no cost, and it changes nothing.

## Files

- `core/problem-rules.ts`: pure rules (grouping, keys, priority, samples, the answer). `npm run check:problems`.
- `core/problems.ts`: the reads, through `db()` for the current org.
- `core/operator-mcp.ts` `listProblems`, named in `core/operator-mcp-rules.ts`.

## What it reads (the last 14 days, at most 30)

| Kind | From | Grouped by |
| --- | --- | --- |
| `step_blocked` | Job steps that went to Blocked (`job_map_steps`), with whose fix it is from `blockOf` | The reason code wrote, with numbers and quotes taken out (`causeOf`), across every job |
| `step_not_done` | A step blocked because its model said NOT DONE twice | The job's step |
| `run_failed` | Failed runs (`agent_runs`), named "Job · step" | The first sentence of the error (`causeOf`) |
| `refused` | Cards OPERATOR's safety rules refused (`agent_actions`), when proposed or when applied | The reason (`causeOf`) |
| `ops` | The Ops check's Fix-now rows, except runs and refusals, which the feed groups itself over more days | The row |
| `tool_wanted` | Tools someone asked for that OPERATOR doesn't have (slice 2, below) | The tool's name, however it was asked (`toolKey`) |

Left out: a person's own choices (`OWNER_CHOICE_WHYS` in `core/jobmap-rules.ts`: they stopped the run, or turned down, let
expire, undid or sent back the step's card). A block that is the person’s to fix ("Needs you", other than a model saying it couldn’t finish) counts only once it has
happened 3 times (`PRIORITY_RULES.youRepeatMin`): then the product is what's confusing. A doer's run that failed and then
blocked its step shows in both `run_failed` and `step_blocked`.

## Each problem

A **key** (`kind:hash`) that stays the same for the same cause, day after day, so a card or an issue can be matched to it;
a title in code's words; whose it is (OPERATOR's, a safety rule, or the person's but repeating); how many times, how many
in the last 7 days, how many job runs it stopped; where ("Job · step", at most 5); first and last seen; up to 2 samples of
the error, each one line, cut to 160 characters, links and addresses taken out, in quotes and labelled as the run's or
service's own words; a link into OPERATOR; and whether it happened only in practice runs.

## Priority (worked out in code, `PRIORITY_RULES`)

- **P1**: it stopped 2 or more job runs, it is an Ops check Fix-now row, or 3 or more approved changes were refused for
  one reason.
- **P2**: it happened 3 or more times in the last 7 days, or a tool OPERATOR doesn't have was asked for 3 or more times.
- **P3**: the rest.

At most 50 problems, P1 first, then the most often.

## Tools OPERATOR doesn't have (slice 2, decided 2026-12-16)

Three places say a tool is missing, and the feed counts them as one `tool_wanted` problem per tool:

- **Job chat and `draft_job`.** When `cleanDraft` (`core/job-draft-rules.ts`) drops a tool or action id that isn't in the
  catalog, meets a step kind OPERATOR doesn't know, or reads the `needs` words a reply put on an owner's step it made
  because no listed tool could do it (the chat prompt asks for them), it keeps the name in `wanted`: lower case letters,
  digits and spaces, no links, addresses or phone numbers, 60 characters, each name once, at most 12 a draft
  (`WANTED_CAPS`). A tool OPERATOR has that is only not connected isn't counted. The names are a model's words, kept on
  the draft (`job_drafts.wanted`, migration `20270315090000_job_draft_wanted.sql`) as data; `needs` never reaches the map.
  Each reply in a talk writes the whole map again, so a step's new words replace its old ones and a need goes when its
  step does (`wantedAfter`): one need worded three ways is one ask.
  Before the migration, drafts are kept without it and nothing is counted.
- **Find a tool.** Open `connector_requests`, one ask per note in the window (`docs/custom-servers.md`). Those asks still
  make their own Build Board card where that is set up.
- **A step that says it had no tool.** A step blocked on NOT DONE whose words match fixed phrases in code (`NO_TOOL`:
  "no tool", "don't have access", "isn't connected", "can't reach") stays its own `step_not_done` problem, marked
  `lacks_a_tool` and titled so.

A tool asked for is new work for the owner to pick, so it is never P1: P2 at 3 or more asks in the window
(`PRIORITY_RULES.askedP2`), else P3. Each says where it was asked from (job chat, your Claude, Find a tool).

## Who can read it

`list_problems` is a read tool for **owners only**: it spans the whole business. It runs in the business through
`withOrg`, reads the member's role again on every call, and answers through `answerText`, which scrubs secrets. Samples
are data: they never pick a fix, recipient, URL, product or category.
