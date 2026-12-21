import { notFound, redirect } from "next/navigation";
import { requireSession } from "@/dashboard/data";
import { getJob, rememberedLines } from "@/core/jobmaps";
import { editorMenu } from "@/dashboard/jobmaps";
import { JobEditor } from "@/dashboard/components/jobsClient";
import { atLeast } from "@/core/roles";
import { deskOf } from "@/core/job-desk";
import { deskBadge } from "@/core/job-desk-rules";
import { runsNumbers } from "@/core/recaps";
import { dayWords, numberWords } from "@/core/recap-rules";
import { suggestedDirections } from "@/core/coordinator";
import { linkFor } from "@/core/start-link";
import { orgId } from "@/core/tenancy";
import { selfOrigin } from "@/dashboard/aiConnect";
import { env } from "@/core/env";
import { readStart } from "@/core/jobmap-rules";

// Edit a job's map (docs/job-maps.md, slice 1). Owner only: saving gives each step's doer its tools. One read round.
export default async function EditJob({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const [me, got, menu] = await Promise.all([requireSession(), getJob(id), editorMenu()]);
  if (!atLeast(me.role, "owner")) redirect(`/jobs/${id}`);
  if (!got) notFound();
  if ("missing" in got) return <div className="dp jb"><p className="jb-note">{got.missing}</p></div>;
  // the job's desk (picture references slices 2 and 3): a picture step may tick its pictures, a video may start from one,
  // and a model step may read any file but a clip
  // and the numbers the last run had (run recaps slice 2), for the Recap panel's tiles, in the same round
  // and the start link (job starts slice 2): its address parts and token dates, never the token
  const [desk, last, kept, suggested, lk, org, origin] = await Promise.all([deskOf(got.job.id).catch(() => ({ files: [] })), runsNumbers(got.job.id, { limit: 1 }).catch(() => []), rememberedLines(got.job.id).catch(() => ({})), suggestedDirections(got.job.id).catch(() => ({})), linkFor(got.job.id).catch(() => null), orgId(), selfOrigin()]);
  const link = { base: env.dashboardUrl ?? origin, org, startId: lk?.startId ?? null, savedOn: !!readStart(got.job.start).start.link, madeAt: lk?.madeAt ?? null, lastUsed: lk?.lastUsed ?? null };
  const lastRun = last.at(-1) ?? null;
  const recapNums = (lastRun?.numbers ?? []).map((n) => ({ key: n.key, label: n.label, value: numberWords(n.value, n.unit) }));
  const picks = "files" in desk ? desk.files.flatMap((f) => (f.kind === "video" ? [] : [{ id: f.id, name: f.name, url: f.kind === "picture" ? f.url : null, kind: f.kind, badge: deskBadge(f) }])) : [];
  return <JobEditor desk={picks} id={got.job.id} title={got.job.title} why={got.job.why ?? ""} department={got.job.department ?? ""} budget={got.job.budget_usd} steps={got.job.steps} start={got.job.start} menu={menu} recap={got.job.recap} recapNums={recapNums} lastRun={lastRun ? dayWords(lastRun.at) : null} kept={kept} coordinator={got.job.coordinator} suggested={suggested} link={link} />;
}
