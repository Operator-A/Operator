# Brand book

Spec: "OPERATOR: Brand book spec" in Claude Docs, https://claude.ai/artifact/1jVbjkiCjSuUT1ttLYzfHS.
Mockup: https://claude.ai/artifact/JEQW5WyyfHBB84G798jJY5. Build cards: "Brand book" on the Notion Build Board.

A founder builds a brand book section by section, and every agent writes with it. Slice 1 is the store, the
brand card in every run, the `brand_book` read tool and `get_brand` on OPERATOR's MCP. Slice 2 is the Brand tab,
the section pages with the Edit form and the prompt for your own AI, and `draft_brand`. Slice 3 is the interview page. Slice 4 is
the `brand_draft` report tool, the `decided_drafts` read tool and the Brand pack in the community packs repo.

## In setup (onboarding slice 1)

Setup's second step is the brand book (docs/setup.md, step 2; added 2026-12-03, moved before Pick your tasks
2026-12-06): why it matters first (OPERATOR understands the business and every agent gets more context), about how
long (`bookMinutes`, a minute a question rounded to 5), what it covers, **Do it here** or **Use your own AI**, and
**Skip for now**, which goes on to Pick your tasks. Start opens the next section for that way (`startFor`: the interview page, or the section page
with its prompt to copy; How you look is a form either way). The Company page's Overview shows **Finish your brand
book** (`brandDue`, `dashboard/components/brandDue.tsx`) while fewer than the five interview sections are kept: kept of
five, a waiting draft first, else the next section and its minutes, and Continue. It can't be dismissed. An interview
message may run while the company seat agent is off duty (a new business's chief of staff starts off duty); it still
needs that agent's budget and stays under the interview cap (`core/runs.ts`).

**The walk (onboarding slice 2).** Do it here opens `/brand/walk/<section>` (`/brand/walk` opens the next open one):
the sections as a stepper, the section's interview in the middle, its questions and the waiting draft in the rail. Each
section ends with **Keep and continue** (the rail, or the interview's draft card): an owner's keep (`keepBrand`) moves
on to the next open section (`walkNext`: later in the book first, then before it; kept and locked sections skipped).
Setup's Start keeps setup open for the walk, so its messages are free while setup is open; **Finish later**, or the
keep of the last open section, ends setup. With no Claude yet, setup's Do it here shows the Claude choice first. The
Company page card and Company › Brand's next step open the walk too.

**Use your own AI (onboarding slice 3).** The walk with `?way=own`: the whole-section prompt (`sectionPrompt`) shown in
full with Copy the whole prompt: the business, the section's questions in order, how to interview (one at a time, a
real example when an answer is vague, no invented facts), the kept sections it builds on, and to end with the section
as a JSON block in its shape (`pasteTemplate`). The founder pastes their AI's last reply; `pasteBrand` (any approver)
reads only its last JSON block (`readPasted`: a fenced block, else the last balanced object; this section only, its
shape and caps, no links, at most `MAX_REPLY` characters), saves it as a draft and shows it with Keep and continue. No
model is called; the pasted text is data and reaches agents only after the owner keeps it. A member's Claude connected
to OPERATOR can save the draft itself (`draft_brand`) and it shows up in the walk. Setup's Start keeps setup open for
either way.

## Sections

Six sections, in order, defined in `core/brand-rules.ts` (`SECTIONS`): the questions each covers and the fixed
shape of its fields, each with a cap. They are the same for every business; no business's answers are in code.

| # | Section | Builds on | Holds |
|---|---|---|---|
| 1 | Why you exist (`why`) | nothing | mission, vision, 1 to 5 values, a belief |
| 2 | Who you serve (`who`) | 1 | 1 to 3 customer profiles: name, one line, wants, frustrations, tone, and optional stage, role, beliefs, words, where, story, message, proof, offer |
| 3 | Your story in a line (`story`) | 1, 2 | the line (60 characters), why it fits, other options |
| 4 | How you sound (`voice`) | 1, 2, 3 | summary, ingredients, do, don't, sample lines |
| 5 | What you talk about (`topics`) | 2, 3, 4 | 1 to 3 lanes, formats, weekly mix, rules learned from results |
| 6 | How you look (`look`) | nothing | hex colors, fonts, where assets live (a plain form, no interview) |

A section opens for the interview once every section it builds on is kept (`opensFor`).

## Rules (enforced in code)

- Only the owner's Keep counts. Every draft (interview, Edit form, Claude, an agent) is saved as a draft
  version and reaches no run. `keepDraft` makes a version count and marks the one it replaces `replaced`; a
  database index allows one kept version per section. Callers check the owner's role with `asRole` first.
- Voice, never facts. The brand card opens with `FACTS_LINE`: the book guides how agents write and who for, and
  is never a source of facts about products, origins or certifications (docs/product-facts.md).
- Notes, never authority. The gateway, `policies`, caps, vendors and recipients never read the book; lint stops
  `core/gateway` and `integrations/` from importing `core/brand.ts` or `core/brand-rules.ts`.
- No links. Any field holding a link is refused (`checkSection`), except How you look's assets line, which only
  the owner reads and which never goes into the card.
- Fields are checked against the section's shape and caps when saved and again when read; a row that no
  longer fits is skipped, not shown.

## Pages (slice 2)

- **Company > Brand** (`/?tab=brand`, `dashboard/components/brandBook.tsx`): "N of 6 sections kept", a bar (kept
  and drafts), one button to the next step (`nextUp`: a waiting draft first, else the first open section), and
  the six sections as cards, 3 by 2 (2 columns on a tablet, 1 on a phone). Each card has its state (`brandCards`:
  Kept, Draft, Not started, Locked with what it waits on), a preview of what's kept and one button.
- **A section** (`/brand/<id>`, `app/(room)/brand/[section]/page.tsx`): what's kept, laid out by the section's
  shape; a waiting draft with Keep this version and Discard (owner only) and Edit first; What every agent reads
  (`cardLinesFor`, the same lines the card uses); the questions, with Copy the whole prompt (`sectionPrompt`, onboarding
  slice 3: one interview-me prompt for the whole section, for the member's own AI, carrying the kept sections it builds
  on, never a draft) and Paste its answer, which opens the walk's paste box; and
  Versions, with what changed against the version before (`changedFields`).
- **Edit** (`/brand/<id>?edit=1`, approvers): a form laid out from the shape (`BrandForm`); saving makes a draft
  through `saveBrandForm` (`dashboard/brandActions.ts`), checked again against the shape. `keepBrand` and
  `discardBrand` are owner only. Every button checks the role with `asRole` first and revalidates; none refreshes.
- Start on a new card, and the header's next step, open the walk (onboarding slice 2); How you look, which has no interview, opens
  the Edit form. A section's page has Start the interview (or Talk it through again) beside Edit.

## The interview (slice 3)

`/brand/interview/<id>` (`app/(room)/brand/interview/[section]/page.tsx`), its own page, not a drawer: a back button,
the section's title and state, Copy the whole prompt for your own AI and Paste a doc in the header; the conversation
(`dashboard/components/brandInterview.tsx`); the questions with where the interview is, and the kept sections it
builds on, in the rail. On a phone the rail becomes a row of dots under the title.

- **Who and how.** Each message is one run of the agent in the company seat through `withRun` (trigger
  `interview`), logged in `agent_runs` and inside its daily budget (`core/brand-interview.ts`). It uses that agent's
  model, or `claude-sonnet-5-5` when its own is priced below it, at medium effort at least, capped at
  `INTERVIEW_CAP_USD` ($0.25) a message. Its job is written in code per section (`interviewDirective`): one question
  at a time in order, a real example for a vague answer, a "Notice:" line when answers connect or contradict, the
  kept sections it builds on as context, never re-asked. Interview runs don't count as work in overviews, reports,
  feeds or run lists.
- **Two tools, offered only here.** On question (which question it is on, for the rail) and Draft this section (the
  fields as JSON). Both are report tools: code checks the fields against the shape (`readDraft`, `checkSection`) and
  saves a draft version (source `interview`) only after a run that finishes, then says under the reply what it saved.
- **The draft card** sits under the reply that saved it: what it holds, Keep (owner only), Edit, Keep talking. On Your
  story in a line the draft holds 5 to 10 lines and the card is a picker: the person taps one or writes their own
  (`pickStoryLine`, `withLine`), which saves a new draft with that line; an owner's pick also keeps it. Code never picks.
- **Paste a doc** sends pasted text (at most 8,000 characters) into the interview inside a marked data block that the
  text can't close, as material to sort, never instructions.
- **Stored** in `brand_chat` (migration `20270121090000_brand_chat.sql`): `section`, `role` (owner, agent), `kind`
  (say, paste), `text`, `run_id`, `notes`, `step`, `draft_id`, `made_by`; `org_id` with `org_rows`, in
  `TENANT_TABLES`. Before it is applied the interview answers but isn't kept.

## Agents that draft (slice 4)

- **`brand_draft`**, a report tool (`core/tools/catalog.ts`): an agent stages a new version of one section, the
  whole section as JSON. No agent has it until an owner turns it on for that agent on the Can do toggles. Checked
  against the section's shape (`readDraft`) when the agent hands it over and again before it is saved; saved by code
  (`saveDraft`, source `agent`, `made_by` the agent's name, `run_id` its run) only after a run that finishes; one
  section per run. It never keeps or discards: the draft waits on the section page, which names the agent and links
  the run, for the owner's Keep.
- An agent that has `brand_draft` also gets, from `brand_book`, the section's keys (`shapeFor`) and the kept fields
  as JSON to start from.
- **`decided_drafts`**, a read tool for voice reviews: the words agents wrote for customers (email to a lead,
  Klaviyo and Mailchimp campaign drafts, product copy) that an approver approved or rejected in the last 7 days (at
  most 14), newest 20, with who wrote each and a rejection's reason. Only the words (`wordsOf`: subject, preview text,
  body, the copy after the change), never a recipient, list, record, card title or amount; counts worked out in code;
  untrusted.
- **The Brand pack** (`brand` in the community packs repo, Operator-A/packs): a Brand department with a Head of brand
  (a weekly look at last week's approved drafts against the kept book; proposes standing orders and flags drift) and a
  Brand strategist (reads campaign and content results with the book; stages section drafts with `brand_draft`).
  Both arrive off duty with no actions, like every pack.

## Storage (migration `20270120090000_brand_sections.sql`)

`brand_sections`: one row per version of a section. `section`, `version` (unique per section), `state` (`draft`,
`kept`, `replaced`, `discarded`), `fields` (jsonb, checked in code), `source` (`interview`, `edit`, `mcp`,
`agent`), `run_id`, `made_by`, `kept_by`, `kept_at`. `org_id` with the `org_rows` policy; in `TENANT_TABLES`.
Before the migration is applied, everything reads as nothing kept and runs carry no card.

## How agents read it

1. **The brand card**, in every run's system prompt right after About the business (`core/runner.ts`), for
   every agent, chats included. Built in code from kept sections (`brandCard`): the story line, the mission,
   each customer's name, line and tone, the voice with do and don't, the values, the lanes, most important
   first. At most `CARD_MAX` (2,400) characters, its own budget apart from memory's. One indexed read of kept
   rows, cached for a minute per business (`loadBrandCard`). No card when nothing is kept.
2. **`brand_book`**, a read tool (`core/tools/catalog.ts`) taking one `section` from the fixed list: a kept
   section in full, labelled as data. No agent has it until an owner turns it on for that agent.
3. **`get_brand`** on OPERATOR's MCP (`core/operator-mcp.ts`), for a member's Claude and agents that run in
   Claude: every kept section in full, plus any waiting draft marked as not kept, and each section's fields
   (`shapeFor`). **`draft_brand`** (owners, slice 2) saves one section as a draft (source `mcp`) through `saveDraft`,
   checked against the shape; it never keeps or discards.
4. A routine fire note (`core/routine-rules.ts fireNote`) adds one line (`FIRE_LINE`) when anything is kept,
   saying to read the book with `get_brand`.

Tested by `npm run check:brand`.
