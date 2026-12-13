// Setup's last step, Your first job (docs/setup.md, jobs slice 2 part 3d, decided 2026-12-13): what a job is in a line, then
// the job editor, or Jobs, or Back to the Brand book. Ready-made jobs come with the job library (jobs slice 4); until then the
// founder writes the first one. Each button is one server action that returns where to go (docs/speed.md).
import type { ActionResult } from "@/dashboard/actions";
import { ActionButton } from "./client";

type Act = () => Promise<ActionResult & { href?: string }>;

export function FirstJob({ owner, make, later, back }: { owner: boolean; make: Act; later: Act; back: () => Promise<ActionResult> }) {
  return (
    <section className="wg-glass ob-welcome wg-enter">
      <div className="wg-eyebrow">Last step</div>
      <h1 className="ob-h2">Make your first job.</h1>
      <p className="ob-sub">A job is a chore you do by hand, written as steps: what goes in, who or what does each step, and what comes out. Start with one you do every week. OPERATOR runs the steps in order, and anything that goes out waits for your OK.</p>
      {owner ? (
        <div className="stack" style={{ gap: 10 }}>
          <ActionButton className="ob-btn wide" action={make} follow>Make your first job</ActionButton>
          <ActionButton className="ob-link" action={later} follow>Not now, go to Jobs</ActionButton>
          <ActionButton className="ob-link" action={back}>Back</ActionButton>
        </div>
      ) : <span className="sub">An owner of this business finishes setup.</span>}
    </section>
  );
}
