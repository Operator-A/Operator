import { requireSession } from "@/dashboard/data";
import { tileMarks } from "@/dashboard/marks";
import { marketData } from "@/dashboard/packMarket";
import { readFilter } from "@/core/pack-market-rules";
import { averyDeptHref } from "@/dashboard/company-rules";
import { PackMarket } from "@/dashboard/components/packMarket";
import { UploadSheet } from "@/dashboard/components/packFiles";
import { askTask, pickTask, uploadPack } from "@/dashboard/packActions";
import { shelfData } from "@/dashboard/taskShelf";
import { atLeast } from "@/core/roles";
import Link from "next/link";

// Packs (docs/packs.md, packs slice 4; approved mockup screen 1): every pack this business can add, searchable and
// filtered by kind and by the tools it reads. Each card opens the pack's page. One read round. The owner uploads a
// pack file here (packs slice 6): ?upload opens the sheet, so back closes it. Community packs (packs slice 7) sit with
// the rest; when the catalog can't be read, one line says so and the others still show. Tasks (task-first onboarding
// slice 5) shows the task list, read in the same round; ?kind=task opens on it (the Company page's Add a task).
export default async function Packs({ searchParams }: { searchParams: Promise<{ kind?: string; tool?: string; q?: string; from?: string; upload?: string }> }) {
  const [sp, me, data, shelf] = await Promise.all([searchParams, requireSession(), marketData(), shelfData()]);
  const owner = atLeast(me.role, "owner");
  return (
    <div className="dp pm">
      <div className="pm-h pf-h">
        <div className="pf-ht">
          <span className="pm-crumb">Company › Packs</span>
          <h1 className="h1">Packs</h1>
          <span className="muted">Tasks, departments and agents you can add. Everything starts off.</span>
        </div>
        {owner && <Link href="/packs?upload=1" scroll={false} className="dp-btn">⤒ Upload a pack</Link>}
      </div>
      <PackMarket cards={data.cards} chips={data.chips} marks={tileMarks([...data.chips.map((c) => c.id), ...data.cards.flatMap((c) => c.tiles)])} start={readFilter(sp, data.chips.map((c) => c.id))} averyHref={averyDeptHref()} down={data.catalog === "down"} tasks={{ shelf, owner, pick: pickTask, ask: askTask }} />
      {owner && sp.upload != null && <UploadSheet closeHref="/packs" upload={uploadPack} />}
    </div>
  );
}
