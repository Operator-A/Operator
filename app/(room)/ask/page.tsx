import { cookies } from "next/headers";
import { Suspense } from "react";
import { agentNames, companySeat, headOf } from "@/core/org";
import { getFloor } from "@/dashboard/data";
import { INBOX_HREF, redOfFloor } from "@/dashboard/inbox-rules";
import { COMPANY_HUE, companyHref, companyTab } from "@/dashboard/company-rules";
import { readSay } from "@/dashboard/ask-page-rules";
import { AskPage } from "@/dashboard/components/askPage";
import { CompanyChat, HandPanel, Sees, seenRuns } from "@/dashboard/components/askChats";
import { SkelPane } from "@/dashboard/components/skeletons";

// The chief of staff's Ask page (docs/department-pages.md, "Pages instead of drawers" slice 3), in place of the sheet
// over the Company page: the chat about the whole company, and what the chief can see (the goals, each department
// head's latest result, what waits on you). Old ?ask=1 and ?say= links on the Company page land here. The Ask your team
// bar (docs/handoffs.md, slice 3) lands here with ?say=…&send=1, which sends its words once; the phone button with ?focus=1.
export default async function CompanyAsk({ searchParams }: { searchParams: Promise<{ from?: string; say?: string; send?: string; focus?: string }> }) {
  await cookies(); // per request only
  const [f, sp] = await Promise.all([getFloor(), searchParams]);
  const org = f.chart;
  const seat = org ? companySeat(org) : null;
  const chiefId = seat?.holder === "agent" ? seat.agentId : null;
  const named = chiefId && !f.byId[chiefId] ? await agentNames([chiefId]).catch(() => ({} as Record<string, string>)) : {};
  const chief = (chiefId && (f.byId[chiefId]?.name ?? named[chiefId])) || "Avery";
  // the same red count as the bell and the menu's Inbox (inbox slice 1)
  const waiting = redOfFloor(f);
  const heads = org ? org.departments.map((d) => headOf(org, d.id)).flatMap((h) => (h?.holder === "agent" && h.agentId && f.byId[h.agentId] ? [h.agentId] : [])) : [];
  const from = companyTab(sp.from);
  return (
    <AskPage who={chief} hue={COMPANY_HUE} back={{ label: "Today", href: companyHref(from) }}
      sub="Chief of staff · answers from reports, or hands work to the heads" short="Chief of staff"
      chat={<Suspense fallback={<SkelPane />}><CompanyChat roster={f} tz={f.tz} chiefId={chiefId} chief={chief} say={readSay(sp.say)} autoSend={sp.send === "1"} focus={sp.focus === "1"} /></Suspense>}
      sees={<><Suspense fallback={null}><HandPanel chart={org} chiefId={chiefId} chief={chief} /></Suspense><Sees who={chief} chart={org} deptId={null} latest={seenRuns(f, heads, f.tz)} waiting={waiting} approvalsHref={INBOX_HREF} latestLabel="Latest from each head" /></>} />
  );
}
