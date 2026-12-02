import { redirect } from "next/navigation";
import { requireSession } from "@/dashboard/data";
import { tileMarks } from "@/dashboard/marks";
import { marketData } from "@/dashboard/packMarket";
import { readFilter } from "@/core/pack-market-rules";
import { readSeat } from "@/core/pack-market-view";
import { averyDeptHref } from "@/dashboard/company-rules";
import { tabHref } from "@/dashboard/dept-rules";
import { PackMarket } from "@/dashboard/components/packMarket";
import { askTask, pickTask, uploadPack } from "@/dashboard/packActions";
import { shelfData } from "@/dashboard/taskShelf";
import { atLeast } from "@/core/roles";

// Packs (docs/packs.md, packs slice 4; docs/department-pages.md, "Pages instead of drawers" slice 5): every pack this
// business can add, searchable and filtered by kind and by the tools it reads. Each card opens the pack's page. One
// read round. ?kind=department is Add a department, the chief of staff's card first; ?kind=agent&seat=<seat> fills
// that open seat (the owner's), showing only the agent packs that fit it. The owner adds a pack file from the grid's
// last tile, previewed before it's kept. Community packs (packs slice 7) sit with the rest; when the catalog can't be
// read, one line says so and the others still show. Tasks (task-first onboarding slice 5) shows the task list, read
// in the same round; ?kind=task opens on it (the Company page's Add a task).
export default async function Packs({ searchParams }: { searchParams: Promise<{ kind?: string; tool?: string; q?: string; from?: string; upload?: string; seat?: string }> }) {
  const sp = await searchParams;
  // the old Upload a pack sheet's address: the file tile is in the grid now
  if (sp.upload != null) redirect("/packs");
  const [me, data, shelf] = await Promise.all([requireSession(), marketData(readSeat(sp.seat)), shelfData()]);
  const owner = atLeast(me.role, "owner");
  const seat = owner && data.seat ? { ...data.seat, back: tabHref(data.seat.deptId, "agents") } : null;
  return (
    <div className="dp pm">
      {/* a new address (the menu's Add a department while on Packs, say) starts the filters again */}
      <PackMarket key={[sp.kind, seat?.id, sp.tool, sp.from, sp.q].map((x) => x ?? "").join("|")} cards={data.cards} chips={data.chips} marks={tileMarks([...data.chips.map((c) => c.id), ...data.cards.flatMap((c) => c.tiles)])} start={readFilter(sp, data.chips.map((c) => c.id))} averyHref={averyDeptHref()} down={data.catalog === "down"} tasks={{ shelf, owner, pick: pickTask, ask: askTask }}
        owner={owner} upload={uploadPack} seat={seat} fits={data.fits} />
    </div>
  );
}
