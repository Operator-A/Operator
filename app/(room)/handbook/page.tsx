import { requireSession } from "@/dashboard/data";
import { atLeast } from "@/core/roles";
import { loadHandbookRows } from "@/core/handbook";
import { draftsOf, keptOf } from "@/core/handbook-rules";
import { HandbookView } from "@/dashboard/components/handbookPage";
import { settings } from "@/core/settings";
import { NO_SETTINGS } from "@/core/settings-rules";
import { loadOrg } from "@/core/org";
import { departmentRuleCounts } from "@/core/memory";
import { loadDeptPages } from "@/core/handbook";

// The Handbook (handbook slice 1, docs/handbook.md): one read round, then the view (dashboard/components/handbookPage.tsx).
export default async function HandbookPage() {
  const [me, rows, own, o, pages, ruleCounts] = await Promise.all([requireSession(), loadHandbookRows(), settings().catch(() => NO_SETTINGS), loadOrg().catch(() => null), loadDeptPages().catch(() => ({})), departmentRuleCounts()]);
  const depts = (o?.departments ?? []).map((d) => ({ id: d.id, name: d.name, kept: !!(pages as Record<string, unknown>)[d.id], rules: ruleCounts[d.id] ?? 0 }));
  return <HandbookView kept={keptOf(rows)} drafts={draftsOf(rows)} owner={atLeast(me.role, "owner")} products={own} depts={depts} />;
}
