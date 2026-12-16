import { cookies } from "next/headers";
import { getFloor, requireSession, rulesFor } from "@/dashboard/data";
import { loadInbox } from "@/dashboard/inbox";
import { arrange, cleanParam, filterRows, inboxShow, pickRow } from "@/dashboard/inbox-rules";
import { InboxView, kindLabel, paneRows } from "@/dashboard/components/inbox";
import { atLeast } from "@/core/roles";
import { loadLearned } from "@/dashboard/learned";

// The Inbox (docs/inbox.md, inbox slice 1): everything that waits on a person, from every department, in one list.
// Two read rounds: the floor and the session, then every source at once (dashboard/inbox.ts). Which card is open, the
// chip and the department are in the address, so Back works and a link opens one card.
export default async function InboxPage({ searchParams }: { searchParams: Promise<{ open?: string; show?: string; dept?: string }> }) {
  const [f, me, sp] = await Promise.all([getFloor(), requireSession(), searchParams, cookies()]);
  const raw = cleanParam(sp.open);
  // a link to the Monday card opens its chip (docs/learning.md, slice 3)
  const show = raw?.startsWith("ln_") ? "learned" : inboxShow(sp.show), openId = show === "learned" ? null : raw, dept = cleanParam(sp.dept);
  // the Monday card's rows are read only when its chip is picked, beside the Inbox's own round (which then skips History and the
  // rest the chip doesn't draw: only the chips' counts show)
  const [d, learned] = await Promise.all([loadInbox(f, show !== "learned"), show === "learned" ? loadLearned(f).catch(() => null) : Promise.resolve(null)]);
  const rows = arrange(d.cards, openId, kindLabel);
  const shown = filterRows(rows, show, dept);
  // a card asked for that was decided since opens nothing (never the next card under the same button); an empty chip opens nothing
  const open = openId ? pickRow(rows, openId) : pickRow(shown, null);
  const gone = !!openId && !open;
  // every drawn card's Reject needs its agent's rules (one read per agent, after the round): cards open without the server
  const aps = paneRows(shown, open).filter((r) => !r.members && r.card.source === "approval").map((r) => d.approvals[r.card.ref]).filter(Boolean);
  const rules = aps.length ? await rulesFor(aps).catch(() => ({})) : {};
  return <InboxView f={f} d={d} rows={rows} shown={shown} open={open} picked={!!openId} gone={gone} show={show} dept={dept} approver={atLeast(me.role, "approver")} owner={atLeast(me.role, "owner")} rules={rules} learned={learned} />;
}
