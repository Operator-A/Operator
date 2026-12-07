import { requireSession } from "@/dashboard/data";
import { atLeast } from "@/core/roles";
import { handbookNow, loadDeptDrafts, loadDeptPages, loadHandbookRows } from "@/core/handbook";
import { draftsOf, keptOf, staleDays, staleSections } from "@/core/handbook-rules";
import { HandbookView } from "@/dashboard/components/handbookPage";
import { settings } from "@/core/settings";
import { NO_SETTINGS } from "@/core/settings-rules";
import { loadOrg } from "@/core/org";
import { departmentRuleCounts } from "@/core/memory";

// The Handbook (handbook slice 1, docs/handbook.md): one read round, then the view (dashboard/components/handbookPage.tsx).
// Slice 4 adds department drafts and Still true? (worked out in code from the kept rows' dates) to the same round.
export default async function HandbookPage() {
  const [me, rows, own, o, pages, ruleCounts, deptDrafts, now] = await Promise.all([requireSession(), loadHandbookRows(), settings().catch(() => NO_SETTINGS), loadOrg().catch(() => null), loadDeptPages().catch(() => ({} as Awaited<ReturnType<typeof loadDeptPages>>)), departmentRuleCounts(), loadDeptDrafts().catch(() => ({} as Awaited<ReturnType<typeof loadDeptDrafts>>)), handbookNow()]);
  const depts = (o?.departments ?? []).map((d) => {
    const page = pages[d.id], days = page ? staleDays(page.row, now) : null;
    return { id: d.id, name: d.name, kept: !!page, rules: ruleCounts[d.id] ?? 0, draft: deptDrafts[d.id] ?? null, stale: page && days != null ? { id: page.row.id, days } : null };
  });
  return <HandbookView kept={keptOf(rows)} drafts={draftsOf(rows)} stale={staleSections(rows, now)} owner={atLeast(me.role, "owner")} products={own} depts={depts} />;
}
