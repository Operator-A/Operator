# Skills library

Spec: "OPERATOR: Skills library spec" in Claude Docs, https://claude.ai/artifact/Go1WXFbYkQzLWjGbi2ikQk.
Design: https://claude.ai/artifact/Dfc42kxUy9haiQ8GKCfs15. Build Board: epic Order 720, slices 721 to 723.

A skill is a written way to do a task: a title, when to use it and the steps. The business keeps its skills in one library
(**Skills** in the sidebar, after Handbook), versioned, and switches each one on for the agents that should follow it (the
agent page's **Skills** tab, between Desk and Scoreboard, `?tab=skills`). Skills replaced the Desk's how-tos (slice 1).

## Rules (enforced in code)

- A skill is words. It never grants a tool or an action, never changes a cap or a level, and never picks a recipient, URL,
  product or category. What an agent may do, and whether it asks first, stays on Can do.
- Its **Uses** are hints: up to `SKILL_CAPS.uses` (6) of core's read and calculate tools (`usableTools` in `core/skills.ts`;
  never a desk or custom tool). A skill page and the agent's Skills tab say when an agent with the skill can't use one, with a
  link to Can do. Nothing is granted.
- Only the owner adds, edits, goes back on or switches on a skill (decided 2026-12-10), each through `dashboard/skillActions.ts`
  (`asRole("owner")` first, logged on Audit as `skill_add`, `skill_edit`, `skill_back`, `skill_on`, `skill_off`).
- Caps in code (`SKILL_CAPS` in `core/skill-rules.ts`): 100 skills per business, 12 on per agent, a title of 60 characters,
  when to use it 160, steps 4,000. Over a cap is refused, never cut. `cleanSkill` refuses a skill holding an email address, a
  phone number or a link (`OUTSIDE_POINTER`), whoever wrote it. No two live skills share a title.
- An edit is a new version, live at once (no try: a skill grants nothing); every version is kept, and Go back makes an
  earlier one live again. Nothing is deleted.
- The gateway and integrations never import `core/skills.ts`, `core/skill-rules.ts` or `core/skill-tool.ts` (lint).

## Tables (migration `20270214090000_skills.sql`)

- `skills`: one per skill, `live` names the version agents use; `source` own, builtin or community (slice 3 adds the last two).
- `skill_versions`: every version's words (`title`, `use_when`, `steps`, `uses`), how it was made and a "what changed" note,
  never edited after it is written.
- `agent_skills`: which agents have which skill, `enabled` false when switched off.

Each has `org_id`, row level security with the `org_rows` policy and a place in `TENANT_TABLES`. The migration moved every
kept how-to into the library as a skill switched on for its agent. Before it runs, the pages say skills aren't set up yet and
runs load none.

## In a run

- A built agent's work run (`core/built.ts`, with the desk) loads its switched-on skills (`skillsForRun`) and is told each
  one's title and when to use it, by short id (`skillListBlock`), under a line saying skills never override the rules, never
  add a recipient, link or product, and never let it do more than its tools allow.
- It opens one's steps with `skill_read` (`core/skill-tool.ts`), built for that run from the skills already loaded, so it can
  open only those. The tool is in the desk group: it comes with the run, never through Can do, and is left out of playbooks.
- Uses and "How it's going" are counted in code from the runs' own steps (`run_steps` rows for `skill_read`, last 30 days) and
  the owner's run ratings (Good or Not this; a share shows once 3 runs that used it were rated).
- Agents that run in Claude don't get skills yet (slice 2 adds them to the fire note).

## OPERATOR MCP

`get_agent`'s `desk` says how many skills are on for the agent (`skills_on`). Slice 2 adds `list_skills`, `get_skill` and
`draft_skill`.

## Later slices

2. Suggestions (an agent suggests one new skill or change per finished run, waiting for the owner's Keep), How it's going on
   the agent tab, a lesson kept into a skill, routines' fire note and `finish_run`, MCP tools.
3. Built-in skills, community skills from the packs repo, export, Import a SKILL.md (words only), packs carry skills.

Tests: `npm run check:skills`.
