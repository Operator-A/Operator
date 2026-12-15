import Link from "next/link";
import { getRoster, getTz, requireSession } from "@/dashboard/data";
import { getRunWho } from "@/core/run-who";
import { whoLine } from "@/core/run-who-rules";
import { atLeast } from "@/core/roles";
import { readOpsOnce } from "@/core/ops";
import { OPS_RULES } from "@/core/ops-rules";
import { OpsCheck } from "@/dashboard/components/opsCheck";
import { SpendCard } from "@/dashboard/components/spendCard";
import { emailState } from "@/integrations/email";
import { m4 } from "@/dashboard/format";
import { CLAUDE_WAITING, clock, dayLabel } from "@/dashboard/dept-feed";
import { inClaude, runLook } from "@/dashboard/status";
import { deptHue } from "@/dashboard/dept-rules";
import { IntentLink } from "@/dashboard/components/intentLink";
import { runLine } from "@/core/run-brief-rules";
import {
  ACTIVITY_HREF, NO_DEPT, RESULTS, RESULT_LABEL, STARTS, START_LABEL, activityHref, activityQ, byDay, filtered, matchRuns, totalsLine,
} from "@/dashboard/activity-rules";

type Q = { dept?: string; status?: string; trigger?: string; q?: string };

// Activity (docs/activity.md): the Ops check (docs/ops.md) and every real run on one page. What needs fixing first, then
// every run (each opens its replay at /runs/<id>), named by its job and step, filtered by the jobs' department labels.
export default async function Activity({ searchParams }: { searchParams: Promise<Q> }) {
  // one round (card 302): the runs, who each run was, the time zone, the Ops check, the alert email
  const [sp, roster, runWho, tz, ops, mail, me] = await Promise.all([searchParams, getRoster(), getRunWho(), getTz(), readOpsOnce(), emailState(), requireSession()]);
  const depts = runWho.depts.map((name, i) => ({ id: name, name, hue: deptHue(i) }));
  const q = activityQ(sp, runWho.depts);
  const hueOf = Object.fromEntries(depts.map((d) => [d.id, d]));
  const rows = matchRuns(roster.runs, q, runWho.who);
  const spendNames = Object.fromEntries(Object.keys(ops.facts.spend?.byAgent ?? {}).map((id) => [id, whoLine(runWho.who(id))]));
  const chip = (id: string, label: string, hue?: string) => (
    <IntentLink key={id} href={activityHref(q, { dept: id })} className={"act-chip" + (q.dept === id ? " on" : "")} style={hue ? ({ "--hue": hue } as React.CSSProperties) : undefined}>
      {hue && <i />}{label}
    </IntentLink>
  );
  const seg = (key: "result" | "start", label: string, opts: readonly string[], names: Record<string, string>) => (
    <nav className="co-vseg" aria-label={label}>
      {["all", ...opts].map((v) => <IntentLink key={v} href={activityHref(q, { [key]: v })} className={q[key] === v ? "on" : ""}>{names[v]}</IntentLink>)}
    </nav>
  );

  return (
    <div className="stack act">
      <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
        <h1 className="h1">Activity</h1>
        <span style={{ fontSize: 13.5 }} className="muted">Every run of your jobs, and anything that’s broken</span>
      </div>

      <div className={"ops-grid" + (ops.facts.spend ? "" : " solo")}>
        <OpsCheck findings={ops.findings} fine={ops.fine} checkedAt={`at ${clock(new Date(ops.facts.now).toISOString(), tz)}`} owner={atLeast(me.role, "owner")} />
        {ops.facts.spend && <SpendCard spend={ops.facts.spend} hot={ops.findings.some((x) => x.key === "pace")} names={spendNames} />}
      </div>

      <section className="card act-runs" id="runs">
        <div className="row wrap" style={{ gap: 10 }}><span className="card-t">Runs</span><span className="sp" /><span className="muted" style={{ fontSize: 12 }}>Every real run, last 60 days. Tap one to replay it.</span></div>
        {depts.length > 0 && <div className="act-fil">{chip("all", "All")}{depts.map((d) => chip(d.id, d.name, d.hue))}{depts.length > 0 && chip(NO_DEPT, "No department", "var(--mut)")}</div>}
        <div className="act-fil">
          {seg("result", "Result", RESULTS, RESULT_LABEL)}
          {seg("start", "How it started", STARTS, START_LABEL)}
          <form action={ACTIVITY_HREF} className="act-search">
            {q.dept !== "all" && <input type="hidden" name="dept" value={q.dept} />}
            {q.result !== "all" && <input type="hidden" name="status" value={q.result} />}
            {q.start !== "all" && <input type="hidden" name="trigger" value={q.start} />}
            <input className="input" name="q" defaultValue={q.q} placeholder="Search summaries and errors" aria-label="Search runs" />
          </form>
        </div>
        {!roster.ok && <div className="card" style={{ background: "var(--red-soft)", color: "var(--red-ink)" }}>{roster.problem}</div>}
        {byDay(rows.slice(0, 300), tz, roster.now).map((g) => (
          <div key={g.day}>
            <h6 className="act-day">{g.day}</h6>
            {g.runs.map((r) => {
              const w = runWho.who(r.agent_id), d = w.dept ? hueOf[w.dept] : undefined, look = runLook(r, roster.now);
              return (
                <Link key={r.id} href={`/runs/${r.id}`} className="act-run" title={dayLabel(r.started_at, tz, roster.now)}>
                  <span className="act-tm">{clock(r.started_at, tz)}</span>
                  <span className="act-mid">
                    <span className="act-who" style={{ "--hue": d?.hue ?? "var(--mut)" } as React.CSSProperties}><i />{w.name}{w.sub && <span className="muted">· {w.sub}</span>}</span>
                    <span className="act-sum">{inClaude(r, roster.now) ? CLAUDE_WAITING : r.status === "running" ? "Working now." : r.error ? `Error: ${runLine({ error: r.error, status: "failed" })}` : runLine(r) || "Ran."}</span>
                  </span>
                  <span className="act-rt"><span className="act-st" style={{ background: look.bg, color: look.fg }}>{look.label}</span>{r.status === "skipped" ? "—" : m4(r.cost_usd)}</span>
                </Link>
              );
            })}
          </div>
        ))}
        {!rows.length && <div style={{ padding: 32, textAlign: "center", fontSize: 14 }} className="muted">No runs match.</div>}
        <div className="act-foot">
          <span>{totalsLine(rows)} · {m4(rows.reduce((s, r) => s + r.cost_usd, 0))} spent</span>
          {filtered(q) && <Link href={ACTIVITY_HREF}>Clear filters</Link>}
        </div>
      </section>

      <span className="sub">
        {mail.ok ? `Fix-now items also email you, once when they start and then at most every ${OPS_RULES.REALERT_HOURS} hours while they last.` : `Fix-now items show here. ${mail.text}`}
      </span>
    </div>
  );
}
