# Apollo (decided 2026-12-17)

Jobs find the right people to talk to at a company, and read the contacts saved in the business's own Apollo
account, with no CSV export. This came from a job drafted in chat whose first step was the owner exporting
contacts from Apollo by hand (problems feed, `tool_wanted`).

## Slice 1: the connection and two free searches

- **Apollo people search** (`apollo_people`): people at companies by company website (bare domains, at most 10),
  job titles (at most 10), one seniority and places (at most 5). Name, title, company, place and whether Apollo
  holds an email or a direct phone. Apollo's People API Search costs no credits and returns no addresses.
- **Apollo saved contacts** (`apollo_saved_contacts`): contacts saved in the business's Apollo, optionally
  matching words. Name, title, company, place and whether Apollo verified the email. The address itself is
  dropped by our server and never reaches a model. Search for Contacts costs no credits.
- 25 a page, at most 20 pages; how many there are in all is worked out in code.
- Each person or contact carries a pick (`apollo_person`, `apollo_contact`), so a later step names one without
  typing an id. Slice 2 uses `apollo_person` to look up a verified work email in code.
- Job library: **Find contacts at your leads** (Sales).

## The key

Apollo's hosted MCP server can send emails, run sequences and spend credits, so our own server
(`integrations/apollo-server.ts`) runs in the app over Apollo's REST API. Apollo keys can be limited to chosen
endpoints, so the owner makes one with only `api/v1/mixed_people/api_search`, `api/v1/contacts/search` and
`api/v1/people/match` ticked:

1. In Apollo, open **Settings > Integrations > API Keys** and tap **Create new key**.
2. Name it **OPERATOR agents**. Leave **Set as master key** off.
3. Tick only **api/v1/mixed_people/api_search**, **api/v1/contacts/search** and **api/v1/people/match**, then tap
   **Create API key**.
4. Copy the key (Apollo shows it once) and paste it on **Connections > Apollo**.

When it is pasted, `checkApolloKey` runs both searches (one result each, free) and asks for a read we never use
(the account's labels). A key that reaches that read is a master key or has extra endpoints ticked, and is refused.
Nothing is written. A key made for slice 1 (without `api/v1/people/match`) still searches; work email lookups
then stop with a note saying which endpoint to tick, and no credit is spent.

## Rules

- `integrations/apollo-server.ts` is the only file that calls Apollo; only `integrations/mcp.ts` reaches it (lint,
  `check:mcp`). The key is in the vault, sent only in the `x-api-key` header to `https://api.apollo.io`, and
  requests never follow redirects. A 401 pauses the connection until the owner pastes a new key.
- The only call that spends credits is the work email lookup, a report tool only code calls (never offered to a
  model). No personal email, phone, bulk or organization enrichment, create, update, delete, sequence or email call
  exists on the server (`check:apollo` fails on one).
- Names and titles come from Apollo's records: untrusted data. They never choose a recipient, URL, product or
  category.

## Slice 2: verified work emails onto new leads, with credit caps

- **Add leads to the leads list** (`report_leads`) takes an optional `apollo_person` pick from an Apollo people search
  in the same run, for a lead whose own pages publish no email. The model never types an Apollo address.
- After a run that finished, code saves the new leads, then for each one with a pick and no email
  (`core/apollo-leads.ts`) looks up the person's work email (`apollo_work_email`, People Enrichment, 1 credit) with
  personal emails and phones switched off. It keeps the address only when Apollo marks it **verified** and it is at
  the lead's own website (not another company, not a free mail address; a lead kept by a shared profile such as an
  Instagram page gets none). It goes on the lead only if the lead still has no email, with `email_source = 'apollo'`.
- Every lookup is counted on its lead (`apollo_checked_at`), whatever Apollo answered. Caps in code, start values
  and the most a business may set, lowered on Settings: **Apollo work emails per run** (25) and **per day** (100, in
  the business's day; Settings shows how many were used today). Over a cap, the rest are left without a lookup and
  the run's note says so.
- Labelled everywhere it shows: the leads list read (`emailFrom: "Apollo"`), the Notion leads page ("from Apollo,
  verified") and the draft card ("email from Apollo"). Addresses from a lead's own pages are `website`.
- A first email to any lead is still an approval card through the gateway, which reads the recipient from the lead
  row, never from the proposal. That holds for Apollo addresses, for good.
- Migration `20270316090000_lead_email_source.sql` adds `email_source` and `apollo_checked_at` (additive). Until it
  is applied leads save as before and lookups wait, with a note on the run.

## Files

- `core/apollo-rules.ts`: paths, limits, input checks, query building, reply cleaning, the key check (pure).
- `integrations/apollo-server.ts`: our server. `integrations/apollo.ts`: the calls.
- `core/apollo-leads.ts`: lookups onto new leads, inside the caps (`max_apollo_emails_per_run`, `max_apollo_emails_per_day`
  in `core/gateway/policy.ts`).
- `core/tools/catalog.ts`: `apollo_people`, `apollo_saved_contacts`. `core/job-library.ts`: `find_contacts`.
- `scripts/check-apollo.ts`: `npm run check:apollo`.
