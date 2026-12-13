import { redirect } from "next/navigation";
import { requireSession } from "@/dashboard/data";
import { editorMenu } from "@/dashboard/jobmaps";
import { JobEditor } from "@/dashboard/components/jobsClient";
import { atLeast } from "@/core/roles";
import { JOBMAP_CAPS } from "@/core/jobmap-rules";

// Map a new job (docs/job-maps.md, slice 1). Owner only. One read round.
export default async function NewJob() {
  const [me, menu] = await Promise.all([requireSession(), editorMenu()]);
  if (!atLeast(me.role, "owner")) redirect("/jobs");
  return <JobEditor id={null} title="" why="" budget={JOBMAP_CAPS.budgetUsd.start} steps={[]} menu={menu} />;
}
