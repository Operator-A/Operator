// Setup's last step, Pick your first job (docs/setup.md, jobs slice 2 part 3d and slice 4a, decided 2026-12-13): up to 3
// library jobs that fit the tools just connected, each opening in the job editor as a new job, or the New job page. Each
// button is one server action that finishes setup and returns where to go (docs/speed.md).
import type { ActionResult } from "@/dashboard/actions";
import type { Who } from "@/core/overview-rules";
import { ActionButton } from "./client";

type Act = () => Promise<ActionResult & { href?: string }>;
export interface FirstPick { id: string; title: string; line: string; squares: Who[]; pick: Act }

export function FirstJob({ owner, picks, make, later, back }: { owner: boolean; picks: FirstPick[]; make: Act; later: Act; back: () => Promise<ActionResult> }) {
  return (
    <section className="wg-glass ob-welcome wg-enter">
      <div className="wg-eyebrow">Last step</div>
      <h1 className="ob-h2">Pick your first job.</h1>
      <p className="ob-sub">A job is a chore you do by hand, written as steps. {picks.length ? "These fit the tools you just connected. Pick one to see its steps; you can change any of them before you save." : "Describe one you do every week."}</p>
      {owner ? (
        <div className="stack" style={{ gap: 10 }}>
          {picks.map((p) => (
            <ActionButton key={p.id} className="lb-pick" action={p.pick} follow>
              <span className="lb-sqs" aria-hidden="true">{p.squares.map((w, i) => <i key={i} className={`lb-sq w-${w}`} />)}</span>
              <span className="lb-pick-t"><b>{p.title}</b><span>{p.line}</span></span>
            </ActionButton>
          ))}
          <ActionButton className="ob-btn wide" action={make} follow>{picks.length ? "Pick from all jobs" : "Make your first job"}</ActionButton>
          <span className="lb-row"><ActionButton className="ob-link" action={later} follow>Not now, go to Overview</ActionButton><ActionButton className="ob-link" action={back}>Back</ActionButton></span>
        </div>
      ) : <span className="sub">An owner of this business finishes setup.</span>}
    </section>
  );
}
