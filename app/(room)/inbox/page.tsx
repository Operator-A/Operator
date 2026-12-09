import { cookies } from "next/headers";
import { getFloor, requireSession } from "@/dashboard/data";
import { loadInbox } from "@/dashboard/inbox";
import { arrange, cleanParam, filterRows, inboxShow, pickRow } from "@/dashboard/inbox-rules";
import { InboxView, kindLabel } from "@/dashboard/components/inbox";
import { SEEN_COOKIE, parseSeen } from "@/dashboard/seen";
import { atLeast } from "@/core/roles";
import { askHref, headAgentId } from "@/dashboard/dept-rules";
import { companyAskHref } from "@/dashboard/company-rules";

// The Inbox (docs/inbox.md, inbox slice 1): everything that waits on a person, from every department, in one list.
// Two read rounds: the floor and the session, then every source at once (dashboard/inbox.ts). Which card is open, the
// chip and the department are in the address, so Back works and a link opens one card.
export default async function InboxPage({ searchParams }: { searchParams: Promise<{ open?: string; show?: string; dept?: string }> }) {
  const [f, me, sp, jar] = await Promise.all([getFloor(), requireSession(), searchParams, cookies()]);
  const d = await loadInbox(f, parseSeen(jar.get(SEEN_COOKIE)?.value));
  const openId = cleanParam(sp.open), show = inboxShow(sp.show), dept = cleanParam(sp.dept);
  const rows = arrange(d.cards, openId, kindLabel);
  const shown = filterRows(rows, show, dept);
  const open = pickRow(shown, openId) ?? pickRow(rows, openId);
  const org = f.chart;
  const discuss = (deptId: string | null) => {
    const head = deptId && org ? headAgentId(org, deptId) : null;
    if (deptId && head && org?.departments.some((x) => x.id === deptId)) return { name: f.byId[head]?.name ?? "the head", href: askHref(deptId) };
    return { name: d.chief, href: companyAskHref() };
  };
  return <InboxView f={f} d={d} rows={rows} shown={shown} open={open} picked={!!openId} show={show} dept={dept} approver={atLeast(me.role, "approver")} discuss={discuss} />;
}
