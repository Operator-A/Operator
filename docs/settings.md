# Settings in sections

Settings used to be one long page: thirteen cards one after another, about 12,000px tall on a
desktop with the audit log open, and every visit loaded everything (members, caps, vendors, the
audit log, billing, the shared brain). It is now split into sections. Each section has its own
address and loads only its own data. (Decided 2026-11-22; design canvas "Settings split into
sections".)

## The sections

| Address | Section | What is on it |
| --- | --- | --- |
| `/settings` | General | time zone, theme, who is signed in and sign out; then "How it runs" (`#org`): the org switch card (the Schedule section folded in here, decided 2026-12-15), real runs (Controls), the database lock; last, "Support OPERATOR" (`#support`): one line with Star on GitHub and Buy me a coffee, plain links out from `core/support-links.ts` (decided 2026-12-15) |
| `/settings/business` | Business | The business, Where things go (alert email, website, Shopify store, Mercury accounts; the Notion report pages went with the agents' report tools, decided 2026-12-15), Daily numbers (for the Daily numbers tool in job steps) |
| `/settings/people` | People | everyone who can sign in and their role |
| `/settings/channels` | Channels | each approver links their own Telegram chat for their cards (`docs/channels.md`) |
| `/settings/limits` | Limits | money and email caps, addresses that get no email (the Vendors card left while no payment action exists, decided 2026-12-15; the `vendors` table and its rule stay) |
| `/settings/system` | System | OPERATOR’s database and the token vault, read only (moved from Connections, decided 2026-12-05); the Key vault card says what locks this business’s key (docs/tenancy.md, "The key service"), and Key use lists which saved key was opened, how often and by what ("Key use"); an owner's Change key gives the business a new key ("Changing a business's key") |
| `/settings/brain` | Shared brain (where many businesses are hosted) | sharing the business's counts; Playbook and sign-up codes (admin business owners) |
| `/settings/businesses` | Businesses (admin business owners only) | every business on the deployment; Remove opens `/settings/businesses/<id>`, which removes one with all its data after its exact name is typed (`docs/tenancy.md`) |
| `/settings/audit` | Audit log | who did what, the latest 25, "Show more" for 100 |

`app/(room)/settings/layout.tsx` draws the page title and the section menu; each section is a
`page.tsx` under it. On a desktop the menu is a column on the left, each section with a one-line
hint. At 860px and below it becomes a row of chips that scrolls sideways, above the section.

The sections are listed once, in `dashboard/settings-sections.ts`, each with its own folder. Shared brain
(`BRAIN_SECTION`, `app/(room)/settings/brain`) is in the menu and found only on a deployment that hosts many businesses
(an admin business is set, `hostsManyBusinesses` in `core/admin-org.ts`); a self-hosted install for one business has no
Shared brain section at all. It moved out of `ee/` with the rest of the old paid layer (decided 2026-12-15), and Billing
went with the plan and credits the same day.

## Links that still say `#billing`

Older links (`/settings#brain`, `#playbook`) land on General. The section menu sees the
hash in the browser and moves to the section once (`#billing` stays on General: there is no billing). Every redirect in code now goes to the section
itself (the brain, playbook and sign-up code actions), and server
actions revalidate the whole settings layout, so a change shows on whichever section it was made.

## Dropdowns

Every `select.input` in the app gets one look: no browser arrow, our own chevron, and 40px of room
on the right so the text never runs under it. The chevron has a light and a dark version. The two
selects that had no `input` class (Shared brain's kind, Playbook's "who it's for") get it.

## Playbook and Shared brain

- Shared brain: "Add my business's counts" is a switch on the right of its row (still a checkbox in
  the form, so it posts without script), and the kind of business is a labeled row with the dropdown
  on the right. "What your business adds" stays a fold-out below.
- Playbook: the header row has the count and an "Add a lesson" fold-out button. Each lesson is one
  row: title, who it's for, Draft or Published, and Edit. Edit opens one editor below the row with
  labeled fields and three buttons: Save (keeps it as it is), Publish or Take back to draft (saves the
  edits first, then changes it), and Delete. Publishing with unsaved edits no longer drops them: the
  save action takes `then=publish|unpublish` and does both, each audited as before.

## Phone fixes

- A row with a label on the left and a control on the right (time zone, sign out, the org) stacks
  at 560px and below, so the label is no longer squeezed into a thin column and the sign out button
  no longer touches the card's edge.
- The theme button becomes a Light / Dark switch.

## What is deleted

- The one long `app/(room)/settings/page.tsx` (it becomes General).
- `SettingsCards` slot and its cards (later the `settingsSections` slot, gone with `ee/` on 2026-12-15).
- The `#billing`, `#brain`, `#playbook` anchors in redirects.

## Tests

`npm run check:settings-sections` (pure, reads files):

- every core section in `dashboard/settings-sections.ts` has a `page.tsx` at its address, and every
  folder under `app/(room)/settings/` is a listed section;
- each section page only imports what it shows (General doesn't load the audit log, members or caps;
  the audit page doesn't load caps);
- no redirect or link in code goes to `/settings?…#…`, and `revalidatePath("/settings")` is always
  called with `"layout"`;
- `app/globals.css` styles `select.input` with `appearance: none` and at least 36px on the right,
  and every `<select` in `dashboard/` and `app/` has the `input` class;
- Shared brain is in the menu and found only where many businesses are hosted.

`check:open-core`, `check:signout`, `check:product-facts` and `check:signup-brain` are updated for the new
files and return addresses.
