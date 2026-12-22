# Handbook

Spec: "OPERATOR: Handbook spec" in Claude Docs, https://claude.ai/artifact/9kh69NzXLRZzxzP5HgRdZj.
Mockup: https://claude.ai/artifact/VGpcjmN7iiupUGkVVKLDh9. Build cards: "Handbook" on the Notion Build Board.

The Handbook is what every agent reads about the business, and nothing in it counts until the owner keeps it. It
has five chapters: **About us** (one section), **Products and prices** (read live from Shopify; slice 2, `docs/product-facts.md`), **Policies**
(shipping, returns and refunds, discounts, selling to other businesses, customer care), **Voice** (the brand book's six sections, decided
2026-12-07: Voice is the brand book's name inside the Handbook) and **Departments** (one page per department; slice 3).

Handbook slice 1 (decided 2026-12-07) turned the brand book into the Handbook: the store table was renamed
`handbook_sections`, About us and the five Policies sections joined it, the brand card became the **handbook card**,
the `brand_book` tool became `handbook`, `get_brand`/`draft_brand` became `get_handbook`/`draft_handbook` (the old MCP
names answer until 2026-12-31, `OLD_BRAND_NAMES_UNTIL`), Company > Brand moved to the Handbook page, and `/brand/*`
redirects to `/handbook/*` for 30 days (`next.config.ts`, until 2027-01-06).

Handbook slice 4 (decided 2026-12-07) is proposed edits and Still true?: `brand_draft` became **`handbook_draft`**
(any chapter but Products, and the agent's own department's page), the Today page shows "N handbook edits wait for
you", and a kept section or department page the owner hasn't kept or confirmed in 90 days asks **Still true?**.

Before that, as the brand book: slice 1 was the store, the brand card, the `brand_book` read tool and `get_brand`.
Slice 2 was the Brand tab, the section pages with the Edit form and the prompt for your own AI, and `draft_brand`.
Slice 3 is the interview page. Slice 4 is the `brand_draft` report tool, the `decided_drafts` read tool and the Brand
pack in the community packs repo.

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

Twelve sections in three chapters, defined in `core/handbook-rules.ts` (`SECTIONS`): the questions each covers and
the fixed shape of its fields, each with a cap. They are the same for every business; no business's answers are in code.

| Chapter | Section | Builds on | Holds |
|---|---|---|---|
| About us | About us (`about`) | nothing | what we sell, where we sell and ship, who works here, up to 6 good-to-know lines |
| Voice 1 | Why you exist (`why`) | nothing | mission, vision, 1 to 5 values, a belief |
| Voice 2 | Who you serve (`who`) | 1 | 1 to 3 customer profiles: name, one line, wants, frustrations, tone, and optional stage, role, beliefs, words, where, story, message, proof, offer |
| Voice 3 | Your story in a line (`story`) | 1, 2 | the line (60 characters), why it fits, other options |
| Voice 4 | How you sound (`voice`) | 1, 2, 3 | summary, ingredients, do, don't, sample lines |
| Voice 5 | What you talk about (`topics`) | 2, 3, 4 | 1 to 3 lanes, formats, weekly mix, rules learned from results |
| Voice 6 | How you look (`look`) | nothing | hex colors, fonts, where assets live (a plain form, no interview) |
| Policies 1 | Shipping (`shipping`) | nothing | order to shipped, where we ship, cost, carriers, when a parcel is late |
| Policies 2 | Returns and refunds (`returns`) | nothing | window, condition, damaged in transit, who pays shipping back, where the refund goes, what can't be returned |
| Policies 3 | Discounts (`discounts`) | nothing | when we give one, the most we usually give, never discounted, how codes work |
| Policies 4 | Selling to other businesses (`bulk`) | nothing | who we sell to, minimum order, pricing, payment terms, how to apply |
| Policies 5 | Customer care (`care`) | nothing | reply within, hours, where customers reach us, when to bring the owner in, sign-off |

About us and the five Voice talk sections have an interview; Policies and How you look are short forms. Every section
except How you look has a prompt to copy into your own AI. A section opens for the interview once every section it
builds on is kept (`opensFor`).

## Rules (enforced in code)

- Only the owner's Keep counts. Every draft (interview, Edit form, Claude, an agent) is saved as a draft
  version and reaches no run. `keepDraft` makes a version count and marks the one it replaces `replaced`; a
  database index allows one kept version per section. Callers check the owner's role with `asRole` first.
- Notes, never facts. The handbook card opens with `FACTS_LINE`: the handbook guides how agents write, who for and how
  the business works, and is never a source of facts about products, origins or certifications (docs/product-facts.md).
- Notes, never authority. A policy never changes a cap or what an agent may do: the gateway, `policies`, caps, vendors
  and recipients never read the handbook; lint stops `core/gateway` and `integrations/` from importing
  `core/handbook.ts` or `core/handbook-rules.ts`. The Returns and Discounts pages say so beside the business's real caps
  (`capsNote`, read from `loadCaps`).
- No links. Any field holding a link is refused (`checkSection`), except How you look's assets line, which only
  the owner reads and which never goes into the card.
- Fields are checked against the section's shape and caps when saved and again when read; a row that no
  longer fits is skipped, not shown.

## Pages (handbook slice 1)

- **Handbook** (`/handbook`, `app/(room)/handbook/page.tsx`, in the sidebar under Company): "N edits wait for you",
  the chapter cards (About us, Products and prices, Policies with one bar segment per section, Voice; Products and prices
  shows what is chosen and "Live from Shopify" once a collection is), then Departments (saved rules slice 1,
  `docs/rules.md`: a tile per job label with its saved rules, each opening its rules page), and Waiting for you: every waiting
  draft (`waitingRows`) with Look and Keep (owner only). On a phone the cards stack and the waiting button lists them.
- **A chapter** (`/handbook/chapter/policies`, `/handbook/chapter/voice`, `dashboard/components/handbookChapter.tsx`):
  "N of M sections kept", a bar, one button to the next step (`nextUp`), and the chapter's sections as cards
  (`brandCards` with the chapter's ids). Voice is what Company > Brand was.
- **Products and prices** (`/handbook/chapter/products`, `dashboard/components/handbookProducts.tsx`, slice 2): the
  collections, product fields and offer terms agents may use (moved from Settings), and how an agent sees one product,
  live from Shopify. No sections, no drafts, never in the card (`docs/product-facts.md`).
- **A department's page** (replaced by saved rules, `docs/rules.md`, decided 2026-12-22: `/handbook/dept/<label>` is now the
  department's rules page, which every job step with that label reads. The old page below was removed in jobs slice 2; its
  rows, drafts and card lines go in saved rules slice 3.) Was: (`/handbook/dept/<id>`, slice 3): How we work
  (What we're for, What we watch, How work moves, Rules of thumb; `DEPT_FIELDS`), saved in the owner's words and kept
  as saved (`saveHowWeWork`, owner only, audited `handbook_dept_page`, checked by `checkDeptPage`: caps, no links), and
  the rules this team follows (department rules in `agent_memory`, added and forgotten with `orgAddDeptRule` /
  `orgForgetDeptRule`; department Settings now links here for rules). Stored as a `handbook_sections` row with section
  `dept` and the department's id (migration `20270126090000_handbook_departments.sql`); the general chapters never read
  those rows. Reach follows the chart (`deptLinesFor`): agents seated in the department, its head included, get its page
  in their card (its own 600-character share); the chief of staff gets one line per department, what it is for; no
  other agent sees it.
- **A section** (`/handbook/<id>`, `app/(room)/handbook/[section]/page.tsx`): a back button and the title; on the left a
  waiting draft's banner (who wrote it, its run, Discard and Keep this version, owner only) over the section's fields
  (`fieldRows`: a changed field shows the kept text struck through and the new text marked); on the right What every
  agent reads (`cardLinesFor`), the caps note on Returns and Discounts, the questions with Copy a prompt for your own AI
  (`sectionPrompt`), and Versions.
- **Edit** (`/handbook/<id>?edit=1`, approvers): a form laid out from the shape (`BrandForm`); saving makes a draft
  through `saveBrandForm` (`dashboard/brandActions.ts`), checked again against the shape. `keepBrand` and
  `discardBrand` are owner only. Every button checks the role with `asRole` first and revalidates; none refreshes.
- The walk (`/handbook/walk/<id>`) covers About us first, then the Voice talk sections (`WALK_IDS`); the interview page
  is `/handbook/interview/<id>`. On a wide screen the whole walk scrolls, with the answer box stuck to the bottom. On a
  phone (decided 2026-12-09, `WalkBar` in `dashboard/components/brandWalk.tsx`) one section bar (the section, the
  question, where it sits in the book) and a seven-part line replace the title line, the chips, the heading and the
  rail; tapping it opens a sheet with this section's questions, every section, the cost line and the other way to do
  it. Only the chat scrolls; the answer box sits at the bottom, grows to five lines and is 16px (smaller, and iPhone
  zooms the page in on a tap); while a draft waits, Keep and continue, Edit and Keep talking take its place. The
  own-AI way scrolls as a whole. `check:phone-scroll` measures all of it.

## The interview (slice 3)

`/brand/interview/<id>` (`app/(room)/brand/interview/[section]/page.tsx`), its own page, not a drawer: a back button,
the section's title and state, Copy the whole prompt for your own AI and Paste a doc in the header; the conversation
(`dashboard/components/brandInterview.tsx`); the questions with where the interview is, and the kept sections it
builds on, in the rail. On a phone the rail becomes a row of dots under the title.

- **Who and how.** Each message is one run of the agent in the company seat through `withRun` (trigger
  `interview`), logged in `agent_runs` and inside its daily budget (`core/brand-interview.ts`). It uses that agent's
  model, or `claude-sonnet-5-6` when its own is priced below it, at medium effort at least, capped at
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

## Agents that draft (brand book slice 4; handbook slice 4)

- **`handbook_draft`** (`brand_draft` until handbook slice 4), a report tool (`core/tools/catalog.ts`): an agent
  stages a new version of one section, the whole section as JSON, or (`dept`) of how its own department works. Never
  Products and prices (`DRAFT_IDS`). No agent has it until an owner turns it on for that agent on the Can do toggles.
  Checked against the shape (`readDraft`, or `readDeptDraft` for a department page) when the agent hands it over and
  again before it is saved; saved by code (`saveDraft` / `saveDeptDraft`, source `agent`, `made_by` the agent's name,
  `run_id` its run) only after a run that finishes; one section per run. A department draft goes to the department the
  agent is seated in, read from the chart (`seatOf`), never one the model names; an agent with no department seat
  can't draft one. It never keeps, discards or confirms: the draft waits on the section or department page, which names
  the agent and links the run, for the owner's Keep.
- An agent that has `handbook_draft` also gets, from `handbook`, the section's keys (`shapeFor`) and the kept fields
  as JSON to start from. `handbook` with `dept` returns only the agent's own department's page.
- A spec or pack saved before a rename keeps the tool under its new id (`RENAMED_TOOLS` in `core/agent-spec.ts`;
  migration `20270127090000_handbook_still_true.sql` renames it on saved agents).
- **`decided_drafts`**, a read tool for voice reviews: the words agents wrote for customers (email to a lead,
  Klaviyo and Mailchimp campaign drafts, product copy) that an approver approved or rejected in the last 7 days (at
  most 14), newest 20, with who wrote each and a rejection's reason. Only the words (`wordsOf`: subject, preview text,
  body, the copy after the change), never a recipient, list, record, card title or amount; counts worked out in code;
  untrusted.
- **The Brand pack** (`brand` in the community packs repo, Operator-A/packs): a Brand department with a Head of brand
  (a weekly look at last week's approved drafts against the kept book; proposes standing orders and flags drift) and a
  Brand strategist (reads campaign and content results with the book; stages section drafts with `handbook_draft`).
  Both arrive off duty with no actions, like every pack.

## Still true? and Waiting for you (slice 4)

- **Still true?** A kept section or department page asks once the later of its Keep (`kept_at`) and its last "Yes,
  still true" (`checked_at`) is 90 days old (`STILL_TRUE_DAYS`, `staleDays`), worked out in code on each page read,
  never by a model. How you look never asks (agents don't read it). The page shows an amber banner with **Edit** and
  **Yes, still true** (owner only, `confirmStillTrue`, audited `handbook_still_true`), which only stamps `checked_at`
  on the kept row (`confirmKept`): nothing agents read changes. For a day after, it says "Confirmed today. Next check in
  90 days." A chapter card's chip says Still true? (a draft wins).
- **Waiting for you** on the Handbook page (`waitingList`): drafts to keep (general sections; the old department pages'
  drafts no longer show, saved rules slice 1), oldest first, then the Still true? rows, longest unlooked first; a section with a draft waiting doesn't also ask.
- **Department drafts**: a department page's draft shows on its page with Keep this version and Discard (owner only,
  the same `keepBrand` / `discardBrand`); keeping it is checked as a department page and scoped to its own department.
- **Today**: the Company page's Needs you has one "N handbook edits wait for you" row (`handbookNeedLine`) linking to
  Waiting for you.

## Storage (migrations `20270120090000_brand_sections.sql`, `20270124090000_handbook.sql`, `20270126090000_handbook_departments.sql`, `20270127090000_handbook_still_true.sql`)

`handbook_sections` (`brand_sections` until handbook slice 1): one row per version of a section. `section`, `version`
(unique per section), `state` (`draft`, `kept`, `replaced`, `discarded`), `fields` (jsonb, checked in code), `source`
(`interview`, `edit`, `mcp`, `agent`), `run_id`, `made_by`, `kept_by`, `kept_at`, `checked_at` (slice 4), and `department_id` (empty until
department pages, slice 3). `org_id` with the `org_rows` policy; in `TENANT_TABLES`. The rename keeps rows, ids, the
one-kept index and the policy; a `brand_sections` view (security invoker) keeps the app from before the slice working
while it deploys, and slice 2 drops it. The migration also renames `brand_book` to `handbook` in saved agent specs
(`readSpec` reads the old id too). Before the migration is applied, everything reads as nothing kept and runs carry no card.

## How agents read it

1. **The handbook card**, in every run's system prompt right after About the business (`core/runner.ts`), for
   every agent, chats included. Built in code from kept sections (`handbookCard`), each chapter inside its own share of
   `CARD_MAX` (4,000 characters, `CARD_BUDGET`: About us 600, Policies 1,000, Voice 1,800; Departments gets 600 in slice
   3; Products is never in the card), so a long voice can't push a policy out. Voice lines: the story line, the mission,
   each customer's name, line and tone, the voice with do and don't, the values, the lanes. One indexed read of kept
   rows, cached for a minute per business (`loadHandbookCard`). No card when nothing is kept.
2. **`handbook`**, a read tool (`core/tools/catalog.ts`) taking one `section` from the fixed list: a kept
   section in full, labelled as data. No agent has it until an owner turns it on for that agent.
3. **`get_handbook`** on OPERATOR's MCP (`core/operator-mcp.ts`), for a member's Claude and agents that run in
   Claude: every kept section in full, plus any waiting draft marked as not kept, and each section's fields
   (`shapeFor`). **`draft_handbook`** (owners) saves one section as a draft (source `mcp`) through `saveDraft`,
   checked against the shape; it never keeps or discards. `get_brand` and `draft_brand` answer the same until 2026-12-31.
4. A routine fire note (`core/routine-rules.ts fireNote`) adds one line (`FIRE_LINE`) when anything is kept,
   saying to read the handbook with `get_handbook`.

Tested by `npm run check:handbook`.
