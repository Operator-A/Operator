import { requireSession } from "@/dashboard/data";
import { atLeast } from "@/core/roles";
import { handbookNow, loadHandbookRows } from "@/core/handbook";
import { draftsOf, keptOf, staleSections } from "@/core/handbook-rules";
import { HandbookView } from "@/dashboard/components/handbookPage";
import { settings } from "@/core/settings";
import { NO_SETTINGS } from "@/core/settings-rules";
import { loadDeptTiles, waitingByDept } from "@/core/rule-pages";

// The Handbook (handbook slice 1, docs/handbook.md): one read round, then the view (dashboard/components/handbookPage.tsx).
// Slice 4 adds Still true? (worked out in code from the kept rows' dates); saved rules slice 1 (docs/rules.md) adds the
// Departments: one tile per job label with its saved rules.
export default async function HandbookPage() {
  const [me, rows, own, depts, now, waiting] = await Promise.all([requireSession(), loadHandbookRows(), settings().catch(() => NO_SETTINGS), loadDeptTiles().catch(() => ({ tiles: [], missing: false })), handbookNow(), waitingByDept().catch(() => ({}))]);
  return <HandbookView kept={keptOf(rows)} drafts={draftsOf(rows)} stale={staleSections(rows, now)} owner={atLeast(me.role, "owner")} products={own} depts={{ ...depts, waiting }} />;
}
