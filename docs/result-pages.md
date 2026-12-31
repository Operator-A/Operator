# Tool results in pages

A tool result is never cut off blindly. Before, every result an agent read was cut at 12,000 characters, mid-row, and no
tool could fetch the rest: a list longer than that (discount codes, product copy) blocked any job step that needed all
of it, and running it again hit the same cut.

## How it works

- `core/result-pages.ts` (`pageResult`) splits a result over one page (`RESULT_PAGES.pageChars`, 12,000 characters)
  into pages. It finds the result's longest list (up to 3 levels down) and packs whole rows onto each page, with the
  rest of the result (notes, totals) repeated on every page. Every page is whole JSON; no row is split. Only a single
  row bigger than a whole page is cut, alone on its page, and it says so.
- A server's own text reply, or a result with no list, splits at line ends.
- The model gets page 1 and a note: which rows, how many in all, and how to read the next page.
- `more_rows` (step, page) is a built-in tool offered to every run that has a read or calculate tool (a playbook run
  only when a gathered result was paged). It reads a page from what this run already fetched: nothing is called
  again, so the numbers code worked out over the whole result still match. A later page is wrapped in `tool_data` with
  the same tool and trust label as the first.
- Cap in code: one run reads at most `RESULT_PAGES.runChars` (60,000 characters) through `more_rows`. A long run keeps
  its pages and what it has read across hops.

## Rules

- `more_rows` calls no service and no MCP server; it only reads this run's own earlier results.
- Untrusted results stay untrusted on every page; nothing in a page picks a recipient, URL, product or category.
- Numbers stay computed in code over the whole result.

Tested by `npm run check:pages`.

## In a job step (slice 2)

- When `more_rows` refuses for the read cap, the run says so (`readCapHit`). A job step whose model then says it isn't
  done blocks at once, with no paid retry, as **Not your fault**: "Too much to read". The fix is to narrow the step in
  the map or split it; Run again isn't offered, since it would read the same.
- A step's result longer than a step may hand on (`JOBMAP_CAPS.outputChars`, 8,000 characters) is no longer cut
  silently before the next step: one more try asks for shorter lines, then it blocks as "Too long to hand on".
- Until 2026-12-31 that check could never fire: the runner cut every result to 3,000 characters first, and the next step
  read only 3,000 of what it was handed. Now a job step's result keeps the full limit (`resultChars` in `core/runner.ts`),
  the step is told the limit up front, and the next step reads all of it (`inputChars` = `outputChars`).
- Over the limit, the same run is asked once for a shorter result, before any report is sent. Only if it is still too long
  does the step use its one more try. Any cut left (a tool step's words, a Claude task's result) goes through `handOn`,
  which writes "Cut here" where it cut and keeps the gaps. The run log and every other kind of run keep 3,000.
- Discount codes reads live codes only (active and scheduled) unless the step asks for all.

## Math on a list (decided 2026-12-27)

A step could read a list but not add it up: it was told never to do math, so a total no tool gave was left out. Now every
run that reads gets `do_math` (`core/step-math-rules.ts`), a second built-in tool beside `more_rows`. There is nothing to
turn on: it is in no tool list, step editor or Connections page.

- **What it does**: sum, count, average, highest or lowest of a column, over the rows that pass up to 6 tests (a value, an
  amount or a date range), and also for each value, day, week (from Monday) or month of another column. It works on every
  row the tool returned, on pages the model never opened too, and calls nothing again.
- **The answer is code's number**: it is in the step's numbers, so finish can cite it (`answer`, and `g1`, `g2` for
  groups), and the overall one is in the run's metrics, so the recap shows it. Its name there says which rows it covers
  (`total_amount_usd_category_software`, `..._partial`), so a trend or a goal never compares different things.
- **Partial lists**: a tool that hands back part of a list says so in its data: `shown` and `of`, or `truncated` when it
  holds the most the tool reads (`atCap`), or `cut_lists` naming the short lists when others in the result are whole. The answer then says it is partial, with both counts when the tool knows them. A new
  tool that cuts its list must do the same.
- **Left out and counted**: a row with no usable number, or no usable date for a date test. Money adds in cents; a moment is
  read as a day in the business's time zone.
- **Refused, never a zero**: rows in more than one currency (group by the currency or keep one), a column that isn't there
  (the reply names the real ones), and tests no row passes.
- **Limits**: 20 calculations a run (`MATH_CAPS`), outside the step limit. Only results that come back as rows: not web
  pages or loose text. A long run carries its newest results across hops, up to 1,000,000 characters.
- An untrusted list's answer, group names and column names stay untrusted data.
- The run feed shows one line per calculation, written by code: "Added up amount for 16 of 44 charges, Nov 1, 2026 to
  Nov 30, 2026: -$212.40".

### Comparing two numbers (decided 2026-12-27)

- `difference` (a minus b), `share` (a as a percent of b) and `percent_change` (from b, before, to a, now), like this month
  against last. The answer can be cited and compared again like any other.
- Each number is named by where it is, never typed: a step and key in this run, or a code (`e1`) for a number a step this one
  waits on got in the same job run. Those come from what code saved (`givenFor` in `core/jobmaps.ts`): every number of every tool call
  and calculation that step made (`run_steps`), with what was asked for, so this month and last month stay apart, plus a
  calculation step's value and the owner's number. A Claude session's are its words, so they are left out. A
  step that reads nothing still gets `do_math` when it has such numbers.
- Refused: dividing by zero, a number this run doesn't have, two currencies, and a share or percent change between a negative
  and a positive. Two negatives (money out) are compared by size, so spending twice as much is up 100%.
- Code keeps each number's unit (a currency, a count, a percentage), whether it covers part of a list and whether its tool is
  trusted beside it (`About`, inside the step's saved input). A number
  known to be a count, rate or percentage is never compared with money, and a currency only one side names is never put on
  the answer. Math on an untrusted tool's numbers stays untrusted.
- A comparison with a partial number is partial, a tool's own number too when its read stopped before the end (`whole` on a
  tool's result says its numbers cover everything although the list shown was cut).
- A step is handed at most 40 numbers, spread over the steps it waits on, and is told when there were more. From a tool step that went on in
  batches, only the last batch's numbers are handed on. A calculation step in the job editor works as before.

Tested by `npm run check:step-math`.
