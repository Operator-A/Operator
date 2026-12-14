import { Suspense } from "react";
import Link from "next/link";
import { requireSession } from "@/dashboard/data";
import { listClaudeTasks, type ClaudeTask } from "@/core/claude-tasks";
import { ROUTINE_CAPS, TASK_LINE, taskLine } from "@/core/routine-rules";
import { ClaudeTasks, type TaskView } from "@/dashboard/components/claudeTasks";
import { ConnTabs } from "@/dashboard/components/connGrid";
import { addTask, forgetTask, newTaskToken, renameTask } from "@/dashboard/actions";
import { SkelPane } from "@/dashboard/components/skeletons";

// Connections › Claude tasks (docs/live-events.md, decided 2026-12-14, to the approved mockup): the scheduled tasks
// (routines) on the owner's Claude account that a job step may start. Only the owner adds, edits or forgets one; the list
// reads three tables in one round, so it streams in behind a skeleton (docs/speed.md).
export default async function ClaudeTasksPage() {
  const me = await requireSession();
  return (
    <div className="cx">
      <div className="cx-title"><h1 className="h1">Connections</h1><span className="muted">Your tools, and the Claude tasks a job step can start.</span></div>
      <Suspense fallback={<><ConnTabs on="tasks" /><SkelPane /></>}><TaskList owner={me.role === "owner"} /></Suspense>
    </div>
  );
}

/** What the client card shows: each line worked out in code, once per request. */
function viewsOf(tasks: ClaudeTask[]): TaskView[] {
  const now = Date.now();
  return tasks.map((t) => ({ id: t.id, name: t.name, line: taskLine(t, now), state: t.state.paused ? "paused" : t.state.connected ? "on" : "off" }));
}

async function TaskList({ owner }: { owner: boolean }) {
  const tasks = await listClaudeTasks();
  const view = viewsOf(tasks);
  return (
    <>
      <ConnTabs on="tasks" tasks={tasks.length} />
      <ClaudeTasks tasks={view} owner={owner} line={TASK_LINE} fromAgents={tasks.filter((t) => !t.id.startsWith("ct_")).length}
        caps={`At most ${ROUTINE_CAPS.perAgentHour} starts an hour per task and ${ROUTINE_CAPS.perOrgHour} for the business.`}
        add={addTask} rename={renameTask} newToken={newTaskToken} forget={forgetTask} />
      {!owner && <p className="muted ct-foot">Only the owner adds, edits or forgets a Claude task. <Link href="/jobs">Jobs</Link></p>}
    </>
  );
}
