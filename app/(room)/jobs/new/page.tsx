import { redirect } from "next/navigation";
import { requireSession } from "@/dashboard/data";
import { editorMenu } from "@/dashboard/jobmaps";
import { chainsToMove, jobCatalog } from "@/core/jobmaps";
import { JobEditor } from "@/dashboard/components/jobsClient";
import { atLeast } from "@/core/roles";
import { JOBMAP_CAPS, readMap } from "@/core/jobmap-rules";
import { MOVE_MODEL } from "@/core/jobmap-move-rules";

// Map a new job (docs/job-maps.md, slice 1). Owner only. One read round. With ?chain=<key>, the editor opens on the job
// code built from that saved chain (slice 2, part 2); saving it turns the chain off.
export default async function NewJob({ searchParams }: { searchParams: Promise<{ chain?: string }> }) {
  const { chain } = await searchParams;
  const [me, menu, moves] = await Promise.all([requireSession(), editorMenu(), chain ? chainsToMove(MOVE_MODEL).catch(() => []) : Promise.resolve([])]);
  if (!atLeast(me.role, "owner")) redirect("/jobs");
  const m = chain ? moves.find((x) => x.key === chain) : undefined;
  if (chain && !m) redirect("/jobs");
  if (m) {
    const { map } = readMap(m.map, jobCatalog());
    return <JobEditor id={null} title={map.title} why={map.why} department={map.department} budget={map.budgetUsd} steps={map.steps} start={map.start} menu={menu} fromChain={m.key} notes={m.notes} />;
  }
  return <JobEditor id={null} title="" why="" budget={JOBMAP_CAPS.budgetUsd.start} steps={[]} menu={menu} />;
}
