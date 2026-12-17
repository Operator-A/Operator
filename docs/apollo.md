# Apollo (decided 2026-12-17)

Jobs find the right people to talk to at a company, and read the contacts saved in the business's own Apollo
account, with no CSV export. This came from a job drafted in chat whose first step was the owner exporting
contacts from Apollo by hand (problems feed, `tool_wanted`).

## Slice 1 (this one): the connection and two free searches

- **Apollo people search** (`apollo_people`): people at companies by company website (bare domains, at most 10),
  job titles (at most 10), one seniority and places (at most 5). Name, title, company, place and whether Apollo
  holds an email or a direct phone. Apollo's People API Search costs no credits and returns no addresses.
- **Apollo saved contacts** (`apollo_saved_contacts`): contacts saved in the business's Apollo, optionally
  matching words. Name, title, company, place and whether Apollo verified the email. The address itself is
  dropped by our server and never reaches a model. Search for Contacts costs no credits.
- 25 a page, at most 20 pages; how many there are in all is worked out in code.
- Each person or contact carries a pick (`apollo_person`, `apollo_contact`), so a later step names one without
  typing an id. Slice 2 uses them to look up a verified work email in code.
- Job library: **Find contacts at your leads** (Sales).

## The key

Apollo's hosted MCP server can send emails, run sequences and spend credits, so our own server
(`integrations/apollo-server.ts`) runs in the app over Apollo's REST API. Apollo keys can be limited to chosen
endpoints, so the owner makes one with only `api/v1/mixed_people/api_search` and `api/v1/contacts/search` ticked:

1. In Apollo, open **Settings > Integrations > API Keys** and tap **Create new key**.
2. Name it **OPERATOR agents**. Leave **Set as master key** off.
3. Tick only **api/v1/mixed_people/api_search** and **api/v1/contacts/search**, then tap **Create API key**.
4. Copy the key (Apollo shows it once) and paste it on **Connections > Apollo**.

When it is pasted, `checkApolloKey` runs both searches (one result each, free) and asks for a read we never use
(the account's labels). A key that reaches that read is a master key or has extra endpoints ticked, and is refused.
Nothing is written.

## Rules

- `integrations/apollo-server.ts` is the only file that calls Apollo; only `integrations/mcp.ts` reaches it (lint,
  `check:mcp`). The key is in the vault, sent only in the `x-api-key` header to `https://api.apollo.io`, and
  requests never follow redirects. A 401 pauses the connection until the owner pastes a new key.
- No enrichment, email reveal, phone, create, update, delete, sequence or email call exists on the server
  (`check:apollo` fails on one).
- Names and titles come from Apollo's records: untrusted data. They never choose a recipient, URL, product or
  category.

## Slice 2 (next)

A step hands an `apollo_person` or `apollo_contact` pick to Add leads to the leads list; after the run, code (not
the model) asks Apollo for that person's work email and keeps it only when Apollo marks it verified, labelled
"from Apollo" (`wholesale_leads.email_source`). It spends Apollo credits, capped in code (`APOLLO_CAPS`: 25 a run,
100 a day, the owner may lower them). The key then also needs `api/v1/people/match`. First emails stay approval
cards, forever.

## Files

- `core/apollo-rules.ts`: paths, limits, input checks, query building, reply cleaning, the key check (pure).
- `integrations/apollo-server.ts`: our server. `integrations/apollo.ts`: the read calls.
- `core/tools/catalog.ts`: `apollo_people`, `apollo_saved_contacts`. `core/job-library.ts`: `find_contacts`.
- `scripts/check-apollo.ts`: `npm run check:apollo`.
