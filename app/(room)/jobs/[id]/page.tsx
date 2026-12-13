import { notFound } from "next/navigation";
import { getTz, requireSession } from "@/dashboard/data";
import { checkRecords, compareScores, filesOfRun, getJob, stepHandoffs } from "@/core/jobmaps";
import { loadCaps } from "@/core/gateway";
import { teammateNames } from "@/core/teammates";
import { JobPage } from "@/dashboard/components/jobs";
import { atLeast } from "@/core/roles";
import { MODEL_LIST } from "@/integrations/models";
import { TOOL_LIST } from "@/core/tools/catalog";

// A job's live map (docs/job-maps.md, slice 1): its steps with what each is doing in the run picked (?run=, else the latest),
// the owner's own steps answered in place, a blocked step's Run again, and the job's recent runs. One read round.
const MODELS = Object.fromEntries(MODEL_LIST.map((m) => [m.id, m.label]));
const TOOLS = Object.fromEntries(TOOL_LIST.map((t) => [t.id, t.label]));

export default async function Job({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ run?: string }> }) {
  const [{ id }, sp] = await Promise.all([params, searchParams]);
  const [me, tz, got] = await Promise.all([requireSession(), getTz(), getJob(id, sp.run ?? null)]);
  if (!got) notFound();
  if ("missing" in got) return <div className="dp jb"><p className="jb-note">{got.missing}</p></div>;
  // who decides each step (slice 3): tool steps' levels and suggestions, checked steps' records, the undo window, and the
  // run's pictures and files with short signed links (slice 5a), and each compare step's score (slice 5b): one round
  const checked = got.job.steps.filter((s) => s.kind === "model" && s.check).map((s) => s.key);
  const mateIds = got.job.steps.flatMap((s) => ((s.kind === "model" || s.kind === "action") && s.teammate ? [s.teammate] : []));
  const [handoffs, checks, caps, mates, files, scores] = await Promise.all([stepHandoffs(got.job.steps).catch(() => ({})), checkRecords(got.job.id, checked).catch(() => ({})), loadCaps().catch(() => null), mateIds.length ? teammateNames(mateIds) : Promise.resolve({}), got.run ? filesOfRun(got.run.id) : Promise.resolve({}), compareScores(got.job.id, got.job.steps).catch(() => ({}))]);
  return <JobPage job={got.job} runs={got.runs} run={got.run} steps={got.steps} tz={tz} canAct={atLeast(me.role, "approver")} owner={atLeast(me.role, "owner")} models={MODELS} tools={TOOLS}
    handoffs={handoffs} checks={checks} mates={mates} files={files} scores={scores} undoMinutes={caps?.undo_window_minutes.value ?? 10} />;
}
