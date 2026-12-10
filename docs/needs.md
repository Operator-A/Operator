# Needs a tool

When a run can't finish its job because its agent doesn't hold a tool, the agent says so with a tool, not a paragraph,
and the owner can give it the tool and run it again from the same card. Approved 2026-12-10 (epic "Needs a tool: give
it, run again").

## Slice 1: project tasks

- **Name a tool you need** (`need_tool`, `core/need-tool.ts`). A desk report tool every project task run holds. The agent
  names up to 3 tools, each with one line (140 characters) on what it would do with it. It may only name tools from a menu
  built in code (`core/need-rules.ts` `needMenu`): catalog tools an owner can give (read, calculate, write) that it doesn't
  hold, never the desk, OPERATOR's own agent plumbing, code-only or report tools; Ask the owner while its Can do row is Off;
  and `none` when nothing OPERATOR has can do it. Held during the run, saved only after a run that finishes, on
  `agent_runs.needs` and `project_tasks.needs` (migration `20270213090000_run_needs.sql`).
  The rule comes first in the run's notes and says that writing about a missing tool reaches no one. A run that calls a
  tool it doesn't hold, when that tool is on its menu, has it named for it (`core/runner.ts`, through need_tool's own
  check, why "Tried to use it in this run."): runs were seen saying "I asked for the tool" in prose instead.
  The task note itself says so too (`projectPrompt`), and a finished run that wrote a menu tool's exact id in its result
  without calling need_tool has those ids named for it (`needsFromText`, menu only, matched whole, at most 3).
- **Where the task goes.** A finished run that named a need goes back to **To do** with a **Needs a tool** chip, not to
  Check. It isn't a failed run: the 3-fails drop from Go doesn't count it. Its cost still counts on the project.
- **The strip** on the card, one row per need (`dashboard/projects.ts` `needViews`, `needState`), worked out on the page
  from what is true now:
  - **Give it** (owner only, `dashboard/actions.ts` `giveNeededTool`): the tool is read again from code and from the task,
    then given to the task's agent through the same code as Can do (`applyUse`, `planUse`). A write tool lands at **Ask
    me** after a confirm (and needs real runs on); a read tool is simply on. Logged on Audit and in the project's log. It
    never starts the task.
  - **Connect …**: its connection isn't set up; opens the connection page, which shows **Back to the project**.
  - **Given**: given since the run.
  - **Only some agents may hold this**: a rule in code (`agents` on the action) keeps it for other agents.
  - **Ask you questions**: links to the agent's Can do row.
  - **No tool for this yet** (`none`, or a tool code no longer has): **Do it myself** (an approver's tap, `takeTask`)
    moves the task to Check, noted as done by hand.
- **Run again** is Start: offered once every need is given (`canRunAgain`). Even in Go, a person taps it.
- **Fix:** project task runs now hold Ask you questions (while its Can do row is Allow) and the desk tools, like every
  other work run.
- **Klaviyo campaign drafts** go to any agent the owner gives them to, like Mailchimp drafts (decided 2026-12-10); the
  gateway checks the agent's grants again when it applies one.

A need is a model's request, never a grant: the run never gives itself anything, the why line is shown as the agent's
words, and nothing in it picks a recipient, URL, product or category. Tested by `npm run check:needs`.

## Slice 2 (next)

The same strip on the run page, the agent page's recent runs and an Inbox card; `need_tool` in scheduled runs, chain steps,
hand-offs and chats; a count of asks on Connections; `needs` on MCP `get_run`.
