# Brand book

Spec: "OPERATOR: Brand book spec" in Claude Docs, https://claude.ai/artifact/1jVbjkiCjSuUT1ttLYzfHS.
Mockup: https://claude.ai/artifact/JEQW5WyyfHBB84G798jJY5. Build cards: "Brand book" on the Notion Build Board.

A founder builds a brand book section by section, and every agent writes with it. Slice 1 (this file so far)
is the store, the brand card in every run, the `brand_book` read tool and `get_brand` on OPERATOR's MCP. The
Brand tab (slice 2), the interview page (slice 3) and the Brand pack (slice 4) come next.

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
   Claude: every kept section in full, plus any waiting draft marked as not kept.
4. A routine fire note (`core/routine-rules.ts fireNote`) adds one line (`FIRE_LINE`) when anything is kept,
   saying to read the book with `get_brand`.

Tested by `npm run check:brand`.
