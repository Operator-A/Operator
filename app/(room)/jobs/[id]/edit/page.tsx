import { notFound, redirect } from "next/navigation";
import { requireSession } from "@/dashboard/data";
import { getJob } from "@/core/jobmaps";
import { editorMenu } from "@/dashboard/jobmaps";
import { JobEditor } from "@/dashboard/components/jobsClient";
import { atLeast } from "@/core/roles";
import { deskOf } from "@/core/job-desk";
import { deskBadge } from "@/core/job-desk-rules";

// Edit a job's map (docs/job-maps.md, slice 1). Owner only: saving gives each step's doer its tools. One read round.
export default async function EditJob({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const [me, got, menu] = await Promise.all([requireSession(), getJob(id), editorMenu()]);
  if (!atLeast(me.role, "owner")) redirect(`/jobs/${id}`);
  if (!got) notFound();
  if ("missing" in got) return <div className="dp jb"><p className="jb-note">{got.missing}</p></div>;
  // the job's desk (picture references slices 2 and 3): a picture step may tick its pictures, a video may start from one,
  // and a model step may read any file but a clip
  const desk = await deskOf(got.job.id).catch(() => ({ files: [] }));
  const picks = "files" in desk ? desk.files.flatMap((f) => (f.kind === "video" ? [] : [{ id: f.id, name: f.name, url: f.kind === "picture" ? f.url : null, kind: f.kind, badge: deskBadge(f) }])) : [];
  return <JobEditor desk={picks} id={got.job.id} title={got.job.title} why={got.job.why ?? ""} department={got.job.department ?? ""} budget={got.job.budget_usd} steps={got.job.steps} start={got.job.start} menu={menu} />;
}
