import { notFound, redirect } from "next/navigation";
import { requireSession } from "@/dashboard/data";
import { getJob } from "@/core/jobmaps";
import { editorMenu } from "@/dashboard/jobmaps";
import { JobEditor } from "@/dashboard/components/jobsClient";
import { atLeast } from "@/core/roles";

// Edit a job's map (docs/job-maps.md, slice 1). Owner only: saving gives each step's doer its tools. One read round.
export default async function EditJob({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const [me, got, menu] = await Promise.all([requireSession(), getJob(id), editorMenu()]);
  if (!atLeast(me.role, "owner")) redirect(`/jobs/${id}`);
  if (!got) notFound();
  if ("missing" in got) return <div className="dp jb"><p className="jb-note">{got.missing}</p></div>;
  return <JobEditor id={got.job.id} title={got.job.title} why={got.job.why ?? ""} department={got.job.department ?? ""} budget={got.job.budget_usd} steps={got.job.steps} start={got.job.start} menu={menu} />;
}
