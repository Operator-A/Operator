// The Scoreboard card (scoreboard slice 2), built to the approved mockup's Company and phone boards: a row per agent
// with its number and light, cost this month, approvals and results, behind first. A row opens the agent's
// Scoreboard tab. On a narrow column (a phone, or a third-width widget) each row becomes its own small card, as on
// the phone board (a container query in globals.css). It only draws: every word and number arrives worked out in
// core/scoreboard-rules.ts. Each name carries its stage chip (hire, train and retire slice 3), which replaced the off-duty chip.
import Link from "next/link";
import { boardCounts, type Light, type ScoreRow } from "@/core/scoreboard-rules";
import { scoreHref } from "@/dashboard/agent-page-rules";

const TONE: Record<Light, string> = { red: "r", amber: "a", green: "g" };
const tone = (l: Light | null) => (l ? TONE[l] : "n");

export function ScoreboardCard({ rows, empty }: { rows: readonly ScoreRow[]; empty: string }) {
  const c = boardCounts(rows);
  return (
    <section className="asb-board" aria-label="Scoreboard">
      <div className="asb-bd">
        <div className="asb-bd-h">
          <span className="t"><b>Scoreboard</b><span>This month · behind first</span></span>
          <span className="k"><span><b className="r">{c.behind}</b> behind</span><span><b className="a">{c.close}</b> close</span><span><b className="g">{c.onTrack}</b> on track</span></span>
        </div>
        {rows.length ? (
          <>
            <div className="asb-bd-cols" aria-hidden="true"><span>Agent</span><span>Its number</span><span>Cost</span><span>Approvals</span><span>Results</span></div>
            {rows.map((r) => (
              <Link key={r.id} href={scoreHref(r.id)} className="asb-r">
                <span className="who">
                  <span className="av" style={{ "--h": r.hue } as React.CSSProperties}>{r.initial}</span>
                  <span className="nj"><b>{r.name}{r.chip && <span className={`lf-chip ${r.chip.tone}`}>{r.chip.word}</span>}</b><span>{r.job}</span></span>
                  <i className={`asb-dot pd ${tone(r.light)}`} aria-hidden="true" />
                </span>
                <span className="nm">
                  <i className={`asb-dot ${tone(r.light)}`} aria-hidden="true" />
                  <span className="nv"><span className="v">{r.value != null && <><b>{r.value}</b> </>}<span>{r.what}</span></span> <span className={`s ${tone(r.light)}`}>{r.sub}</span></span>
                </span>
                <span className="cs">
                  <span className="c"><b>{r.cost}</b><span>{r.costSub}</span></span>
                  <span className="c"><b>{r.appr}</b><span>{r.apprSub}</span></span>
                  <span className="c"><b>{r.res}</b><span>{r.resSub}</span></span>
                </span>
              </Link>
            ))}
          </>
        ) : <p className="asb-quiet">{empty}</p>}
      </div>
    </section>
  );
}

/** The card's loading frame, the same height as a short board, while its reads stream in. */
export function ScoreboardSkel() {
  return (
    <section className="asb-board" aria-label="Scoreboard" aria-busy="true">
      <div className="asb-bd">
        <div className="asb-bd-h"><span className="t"><b>Scoreboard</b><span>Counting each agent’s number…</span></span></div>
        {[0, 1, 2].map((i) => <div key={i} className="asb-r ld"><span className="who"><span className="av" /><span className="nj"><i /><i /></span></span></div>)}
      </div>
    </section>
  );
}
