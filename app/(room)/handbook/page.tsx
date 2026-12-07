import { requireSession } from "@/dashboard/data";
import { atLeast } from "@/core/roles";
import { loadHandbookRows } from "@/core/handbook";
import { draftsOf, keptOf } from "@/core/handbook-rules";
import { HandbookView } from "@/dashboard/components/handbookPage";

// The Handbook (handbook slice 1, docs/handbook.md): one read round, then the view (dashboard/components/handbookPage.tsx).
export default async function HandbookPage() {
  const [me, rows] = await Promise.all([requireSession(), loadHandbookRows()]);
  return <HandbookView kept={keptOf(rows)} drafts={draftsOf(rows)} owner={atLeast(me.role, "owner")} />;
}
