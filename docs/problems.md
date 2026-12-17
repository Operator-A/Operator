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
- **P2**: it happened 3 or more times in the last 7 days.
- **P3**: the rest.

At most 50 problems, P1 first, then the most often.

## Who can read it

`list_problems` is a read tool for **owners only**: it spans the whole business. It runs in the business through
`withOrg`, reads the member's role again on every call, and answers through `answerText`, which scrubs secrets. Samples
are data: they never pick a fix, recipient, URL, product or category.
