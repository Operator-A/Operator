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
- Discount codes reads live codes only (active and scheduled) unless the step asks for all.
