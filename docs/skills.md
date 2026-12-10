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
- An agent that runs in Claude can't call `skill_read`, so its fire note carries its switched-on skills whole
  (`fireSkillsBlock`: title, when and steps, fenced, at most `SKILL_CAPS.fireChars`, 12,000 characters); the session's
  record (`claude_session.skills`) keeps their short ids.

## Suggestions (slice 2)

- A built agent's work run that finished ok may suggest one skill in `finish` (`skill`): a new one (`title`, `when`, `steps`) or
  better steps for one it opened this run (`id`, `steps`, `why`; the run's own `skill_read` steps say which, across every hop of
  a long run). An agent that runs in Claude may do the same in `finish_run`, a change only to a skill its fire note carried. A
  member's Claude may suggest one with `draft_skill` (any skill in the library).
- `cleanSuggestion` checks it: a new skill like the owner's but with no Uses (those are the owner's to name); a change keeps the
  skill's title, when and Uses and needs a one-line why; an address, phone number or link is refused whole.
- It is saved in `skill_suggestions` (migration `20270215090000_skill_suggestions.sql`) as a model's words, marked From outside
  when the run read outside text (a routine's always is), within `SKILL_CAPS`: 2 waiting per agent, 10 per business; after
  14 days it drops off (marked expired when next read). Saving one changes no skill and switches nothing on.
- The owner sees it on the Skills page (**Suggested by your team**) and on the agent's Skills tab, a change with the lines that
  differ from the live steps (`diffLines`, worked out in code). **Keep** makes a new skill through the owner's own path,
  switched on for the agent that suggested it (room allowing), or a new version of the steps (refused if the skill changed
  since); **Discard** changes nothing. Both owner only, logged as `skill_keep` and `skill_discard`.
- A waiting lesson's Keep picker on the Desk has **Add to a skill** (owner only): the lesson becomes the last step of one of the
  agent's skills, as a new version, and the lesson itself is discarded so it doesn't also load as a note.
- `list_waiting` lists skill suggestions under `skills`, read only.

## OPERATOR MCP

`get_agent`'s `desk` says how many skills are on for the agent (`skills_on`). `list_skills` lists the library and waiting
suggestions; `get_skill` gives one skill's steps, versions and how it's going; `draft_skill` (owner only) saves a suggestion
that waits for the owner's Keep. `finish_run` takes one `skill`.

## Built-in, community and imported skills (slice 3)

**Browse more** (`/skills/browse`, from the Skills page's header; on the phone, the link under the list) has two tabs, and
each card's **Add to library** puts the skill in the library switched on for no one (owner only, logged as `skill_add` with
where it came from). The owner then picks the agents, as for any skill.

- **Built-in**: the files in `skills/` that ship with OPERATOR, listed in `core/skills-catalog.ts` (`BUILTIN_SKILL_FILES`).
  Adding one is a pull request with a file and a line there.
- **Community**: files in `skills/` of the public repo Operator-A/packs, listed in its `index.json` under `skills` with
  their sha256, merged only after `pack-check` and a maintainer's read (the same path as community packs, `docs/packs.md`).
  OPERATOR reads them from the same catalog address (`PACK_CATALOG_URL`; off when empty) at most once an hour, GET only, no
  redirects, a size cap per file, and offers one only while its file matches its hash and passes the checks.
- Every file is checked by `checkSkillFile` (`core/skill-catalog-rules.ts`): id, `kind: "skill"`, version, author, license,
  the OPERATOR it needs, and words through `cleanSkill` (caps, Uses only tools agents can be given, no address, phone number
  or link). A file holds only words: any other field is refused. `npm run -s packs:community -- <packs checkout>` runs the
  same checks for the packs repo's pull requests.
- A library skill from a file keeps `source` (`builtin` or `community`), `source_ref` (`<file id>@<version>`) and its
  author. When a higher version is out, the Skills page's card shows **vN out** and the skill's page shows it with the
  lines that change; **Take vN** (owner only, logged as `skill_edit` from `update`) saves it as a new version, Go back as
  ever. Nothing takes an update by itself.
- **Export** on a skill's page downloads it as a skill file (`skillFileFor`), ready to share by pull request; the owner sets
  the author name. Nothing is sent anywhere.
- **Import a SKILL.md** (`core/skill-md-rules.ts`): a skill written for Claude or another agent tool, words only. The front
  matter's `name` becomes the title, its `description` the when-to-use line (shortened to 160 characters if longer, and the
  preview says so), and the body the steps. Code blocks, attached files, links, addresses and phone numbers are left out and
  named before it's added; nothing it points at is fetched. Steps over 4,000 characters are refused, never cut. The server
  parses it again and checks it with `cleanSkill`; it lands on for no one (`skill_add` from `import`).
- **Packs carry skills**: an agent pack may list up to 4 `skills` (title, when, steps; no Uses), checked by `packProblems`.
  Installing the agent adds each to the library (or uses the one there by that title) and switches it on for that agent,
  room allowing; a skill that can't be added never fails the install. The pack's page lists them under **Skills it brings**.

The gateway and integrations never import `core/skills-catalog.ts`, `core/skill-catalog-rules.ts` or
`core/skill-md-rules.ts` (lint).

Tests: `npm run check:skills`.
