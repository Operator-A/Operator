// The Company page's first-run card (docs/setup.md, task-first onboarding slice 3): for a founder who left First run before
// running one, then the run while it goes and its result for a day. With no pick to run, it offers the task list
// (slice 5). Server-drawn; each button is a client ActionButton bound to startFirstJob. Every line comes from code: the rows, the steps, the cost.
import { TileMark } from "./tileMark";
import Link from "next/link";
import { ActionButton } from "./client";
import { startFirstJob } from "@/dashboard/actions";
import { usd } from "@/core/cost-rules";
import { hm } from "@/dashboard/format";
import { zoneLabel } from "@/core/time";
import { firstSentence } from "@/dashboard/desk";
import { companyHref } from "@/dashboard/company-rules";
import { TILE_BY_ID } from "@/core/tools-step-rules";
import type { FirstJobView, FirstRunView } from "@/dashboard/firstJob";
import { packsHref } from "@/core/pack-market-view";

const waitWords = (r: FirstRunView) => `waits on ${r.waitsOn.map((t) => TILE_BY_ID[t].name).join(" and ")}`;

function Others({ rows }: { rows: FirstRunView[] }) {
  if (!rows.length) return null;
  return (
    <div className="stack rule" style={{ gap: 6, paddingTop: 12 }}>
      <span className="ted-k">Your other picks</span>
      {rows.map((r) => (
        <span key={r.agentId} className="row" style={{ gap: 8, fontSize: 13.5 }}>
          <span className="dot" style={{ width: 8, height: 8, background: r.ready ? "var(--mint)" : "var(--yel)" }} />
          <b style={{ fontWeight: 600 }}>{r.name}</b>
          <span className="ink2">{r.ready ? `ready: approve its playbook on its page when you want it working` : waitWords(r)}</span>
          {!r.ready && <Link href="/connections" className="muted" style={{ marginLeft: "auto", fontSize: 12.5 }}>Connect</Link>}
        </span>
      ))}
    </div>
  );
}

export function FirstJobCard({ v, owner, look = "card" }: { v: FirstJobView; owner: boolean; look?: string }) {
  if (v.phase === "offer" && !v.rows.length) {
    // no pick to run (task-first onboarding slice 5): the card offers the task list instead
    return (
      <section className={look} style={{ gap: 12 }} aria-labelledby="first-h">
        <h2 id="first-h" className="card-t">Pick a task</h2>
        <span className="sub">You haven’t picked a chore for an agent yet. Pick one from the task list. It becomes an agent in its department, ready for its first run once you approve its playbook.</span>
        <div className="row wrap" style={{ gap: 10 }}><Link href={packsHref("task")} className="btn dark sm">See the task list</Link></div>
      </section>
    );
  }
  if (v.phase === "offer") {
    const ready = v.rows.filter((r) => r.ready);
    return (
      <section className={look} style={{ gap: 12 }} aria-labelledby="first-h">
        <h2 id="first-h" className="card-t">First run</h2>
        {ready.length ? <span className="sub">Pick one to go first. It approves its playbook, goes on duty and runs now.{v.averyWaits ? " Avery’s summary of the day starts with it, each morning at 7:00." : ""}</span>
          : <span className="sub">None of your picks can run yet: each waits on a tool. Connect one and it can go first.</span>}
        {v.rows.map((r) => (
          <div key={r.agentId} className="row wrap" style={{ gap: 10, alignItems: "center" }}>
            <span style={{ flex: "1 1 260px", minWidth: 0, display: "flex", flexDirection: "column", gap: 2 }}>
              <b style={{ fontSize: 14.5, fontWeight: 600 }}>{r.name} <span className="ink2" style={{ fontWeight: 500 }}>· {r.title}</span></b>
              <span className="ink2" style={{ fontSize: 13 }}>{r.dept} · {r.ready ? `${r.stepWords.join(", ")}${r.perRun ? ` · about ${r.perRun} a run` : ""}` : waitWords(r)}</span>
            </span>
            {r.ready ? (owner && <ActionButton className="btn dark sm" action={startFirstJob.bind(null, r.agentId)} busyLabel="Starting…">Run it now</ActionButton>)
              : <Link href="/connections" className="btn outline sm" style={{ display: "inline-flex", alignItems: "center", gap: 6 }}><TileMark id={r.waitsOn[0]} />Connect {TILE_BY_ID[r.waitsOn[0]].name}</Link>}
          </div>
        ))}
        {!owner && <span className="sub">An owner of this business starts the first run.</span>}
      </section>
    );
  }
  const r = v.run;
  const going = v.phase === "running";
  return (
    <section className={look} style={{ gap: 12 }} aria-labelledby="first-h">
      <div className="row" style={{ gap: 10 }}>
        <span className={`dot${going ? " pulse" : ""}`} style={{ width: 10, height: 10, background: going ? "var(--acc)" : r?.status === "ok" ? "var(--mint)" : "var(--red)" }} />
        <h2 id="first-h" className="card-t">{going ? `${v.name} is on the first run` : `${v.name} finished the first run`}</h2>
      </div>
      {going ? (
        <span className="ink2" style={{ fontSize: 14 }}>{r ? `Started at ${hm(r.started_at, v.tz)} ${zoneLabel(v.tz, r.started_at)}. ` : "Starting. "}A run usually takes a minute or two; this card updates when it ends.</span>
      ) : r ? (
        <>
          <span className="ink2" style={{ fontSize: 14, textWrap: "pretty" }}>{r.status === "ok" ? firstSentence(r.summary ?? "Done.", 300) : `It didn’t finish: ${firstSentence(r.error ?? r.summary ?? "see the run", 240)}`}</span>
          <span className="muted" style={{ fontSize: 12.5 }}>Ended at {hm(r.ended_at ?? r.started_at, v.tz)} {zoneLabel(v.tz, r.ended_at ?? r.started_at)} · {usd(r.cost_usd)}{v.approvalsPending ? ` · ${v.approvalsPending} approval${v.approvalsPending === 1 ? "" : "s"} waiting for you` : ""}</span>
        </>
      ) : null}
      <div className="row wrap" style={{ gap: 10 }}>
        {r && <Link href={`/runs/${r.id}`} className="btn outline sm">{going ? "Watch the run" : "See the run"}</Link>}
        {!going && !!v.approvalsPending && <Link href={companyHref("approvals")} className="btn dark sm">Review approvals</Link>}
      </div>
      <Others rows={v.rows.filter((x) => x.agentId !== v.agentId)} />
    </section>
  );
}
