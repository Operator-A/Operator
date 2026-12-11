# Channels

Your cards where you are (decided 2026-12-11). Each approver links their own Telegram chat on **Settings › Channels**
(`/settings/channels`), and their new Approve and Answer cards come there, each with an **Open in OPERATOR** button,
and, for the safe ones, buttons that decide them right there.
Texts (SMS) stay on hold, and WhatsApp comes later.

- **Slice 1:** link a chat, cards arrive with Open.
- **Slice 2:** Approve and Not now buttons, only for kinds the Inbox can approve all at once (never money, refunds,
  discounts, stock, shipping, first emails or a new payee), and a question's options, through the same decide code as
  the Inbox, one-use taps. A decided card's message changes to how it ended.
- **Slice 3:** typing in the chat asks your chief of staff (a run through `withRun`), the morning brief and Fix-now
  alerts as options.

## Linking

1. **Connect Telegram** makes a one-time code (18 random bytes) and keeps only its sha256 hash in `channel_codes`,
   for 10 minutes, at most 5 an hour per person. The page opens `https://t.me/<bot>?start=<business id><code>` and
   shows the same link as a QR code for a phone, then asks the server every 4 seconds until the chat is linked.
2. In Telegram the person taps **Start**. The bot's webhook (`/api/hooks/telegram`) checks Telegram's secret header,
   reads only a text message in a private chat, and runs as the business the link names (`withOrg`). The code is
   marked used only while still unused, and the chat is linked to the member who made it (`member_channels`).
3. A chat links to one person per business. Each person links their own; a chat already linked to someone else in
   that business is refused.

`/stop` in the chat unlinks it everywhere. That is the one lookup across businesses: `member_for_chat(kind, chat)`
(`membersForChat` in `core/db.ts`, service role only) returns only (org id, member id) pairs, and each unlink then runs
as that business. **Unlink** on the page does the same for one business. A chat that blocks the bot is unlinked on the
next send.

## What a message says

Code writes every message (`core/channel-rules.ts`). A card's title and draft are an agent's words, so they come under
"<agent> wrote:", with every link-like token (any domain, `@name` or `scheme://`, since Telegram links those by
itself even in plain text), email addresses and phone numbers taken out, at most 1,000 characters, in plain text (no
formatting, so nothing can become a link). Link buttons go back to this OPERATOR only, over https; decide buttons are
below. A lead's email
or street address is never in a message. An approval's draft comes only from its known text fields (subject, caption,
body, text, description, note).

## When it comes

The scheduler (every 15 minutes) runs `sendChannelCards` as each business. Each linked approver gets at most one
message a round: the card itself, or a bundle ("3 new cards came in") that opens the Inbox.

- Only kinds they switched on: Cards to approve and Questions from agents start on. Fix-now alerts and the morning
  brief come in slice 3 and start off.
- Only cards made after they linked and in the last day, each once (`channel_sends`).
- Not during their quiet hours (start 9 PM to 8 AM, in the business's time zone). Cards that came in then arrive in one
  message when quiet hours end.
- At most 20 messages a day (`CHANNEL_CAPS`), a test included; past it, cards wait in the Inbox.
- Drafts still with their lead (the Inbox's FYI) aren't sent. Viewers get nothing.
- Cards are claimed in `channel_sends` before the message goes, so two scheduler runs that overlap never send a card
  twice; a send that fails gives the claim back for the next round. A round spends at most 15 seconds sending, and stops
  when Telegram can't be reached.

Who links which chat (the handle and the chat's last 4 digits) is on Audit. The webhook answers a chat at most 6 times a
minute, and plain typing once an hour.

## Deciding from the chat (slice 2)

A card sent on its own (not in a bundle) gets buttons above its Open button:

- **Approve** and **Not now** on an approval of a kind the Inbox approves all at once (`canFold` in
  `dashboard/inbox-rules.ts`, read from the gateway's own list). Money, refunds, discounts, stock, shipping, first emails,
  a new payee and any kind the gateway doesn't know only get Open. Not now is a reject with kind "not now" and no words,
  so it saves no rule; a reason or a rule needs the Inbox.
- One button per option on a question with 2 to 5 options.
- Hand-off plans aren't sent to Telegram: a plan comes from a person's own ask in OPERATOR's chat, where they already are.

Each button carries `t` + the business's id + a random token (16 bytes); only the token's sha256 is kept in
`channel_taps`, with the card, the member it was made for, what it does, 24 hours, used once. A press arrives at the same
webhook (after the secret) and runs as the business its data names (`withOrg`), then `tapFromTelegram` checks, in order:
the token is live and unused; the chat pressing it is the one that member linked; the member is still an approver; real
runs are on; for an approval, its kind still folds and it isn't with its lead. Then it spends the token (only while unused
and live) and the card's other buttons for that member, and calls the same decide code the Inbox uses
(`core/decide.ts`: `approveCard`, `rejectCard`, `answerCard`, which `approve`, `reject` and `answerAsked` call after
`asRole`). That code reads the card again and refuses one no longer waiting, and every gateway check, cap and the email
floor run as on the web. Audit lines carry `via: telegram`.

The message then changes to how the card ended ("✓ Approved by you at 2:14 PM", "Not now, by you…", "by another
approver", "This card expired") and its buttons go. A card decided anywhere else (the Inbox, another approver, expiry)
gets the same edit on the scheduler's next round (`closeChannelCards`, at most 20 a round; `channel_sends.closed_at`).
A bundle only opens the Inbox, so it isn't edited.

## Rules

- Nothing typed in Telegram approves, rejects or answers anything. The bot answers with a fixed line.
- Only a button press decides a card, only for the kinds above, and only through `core/decide.ts`, the web's own decide
  code; channels reach the gateway no other way (`check:channels`), and never pick a recipient, URL, product or category.
  The only recipient is the chat a member linked to themselves.
- The bot's token is the app's own (`TELEGRAM_BOT_TOKEN`); only `integrations/telegram.ts` calls Telegram's API, and only
  `core/channels.ts` and the hook import it (`check:channels`). The webhook secret (`TELEGRAM_WEBHOOK_SECRET`) is checked
  in constant time before the body is read; one shorter than 16 characters counts as none. A self-hosted OPERATOR makes its own bot.

## Files

| File | What |
| --- | --- |
| `core/channel-rules.ts` | Pure: words, quiet hours, picking cards, the start payload, reading an update, the secret |
| `core/channel-words.ts` | Pure: the caps and the switches' words, shared with the page |
| `core/channels.ts` | Linking, unlinking, settings, the test, the scheduler's send and edits, and a button press |
| `core/decide.ts` | The one decide path: Approve, Reject and an Answer, for the Inbox's actions and a tap |
| `integrations/telegram.ts` | The one file that calls Telegram |
| `app/api/hooks/telegram/route.ts` | The bot's webhook: /start, /stop, /help, anything else |
| `dashboard/channelActions.ts`, `dashboard/components/channels.tsx` | Settings › Channels |
| `supabase/migrations/20270216090000_channels.sql` | `member_channels`, `channel_codes`, `channel_sends`, `member_for_chat()` |
| `supabase/migrations/20270218090000_channel_taps.sql` | `channel_taps`, `channel_sends.closed_at` |

## Setting up the bot

1. In Telegram, open **@BotFather**, send `/newbot`, name it, and copy the token.
2. In the app's settings (Vercel: Project › Settings › Environment Variables) add `TELEGRAM_BOT_TOKEN`, a random
   `TELEGRAM_WEBHOOK_SECRET` (32+ letters and digits) and `TELEGRAM_BOT_USERNAME` (the bot's username), then redeploy.
3. Point the bot at the webhook once, in a browser:
   `https://api.telegram.org/bot<token>/setWebhook?url=https://<your app>/api/hooks/telegram&secret_token=<secret>&allowed_updates=["message","callback_query"]`
   It answers `{"ok":true,"result":true,"description":"Webhook was set"}`. Without `callback_query`, buttons spin and do
   nothing.

Run `npm run check:channels` after a change here.
