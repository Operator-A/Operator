// One connection's page (docs/connections.md, connections at a glance slice 1), to the approved mockup's Gmail and
// Mercury boards: the header with the connection's one line and status, the glance strip, the Tools / Sign-ins
// tabs, and on Tools every tool by its plain name and its real name, one line, its state and the jobs that use it. A
// row opens (a plain <details>) to the job steps that use it and how; a step that writes is on Ask me or Allow, set
// there (StepLevel, the job page's own control). Agents are gone (jobs, decided 2026-12-12): steps pick tools in the
// job editor.
import Link from "next/link";
import type { ReactNode } from "react";
import type { ConnPage, RowView } from "@/dashboard/connection-page";
import type { CrewFloor } from "@/dashboard/data";
import type { ConnTab } from "@/core/connection-tools-rules";
import { connHref } from "@/dashboard/connections";
import { ConnIcon } from "@/dashboard/components/connectionParts";
import { when } from "@/dashboard/format";
import { OffList, TurnOff } from "@/dashboard/components/connectionOff";
import { StepLevel } from "@/dashboard/components/jobsClient";

const PATH = {
  ask: "M18 11V6a2 2 0 0 0-4 0v5M14 10V4a2 2 0 0 0-4 0v6M10 10.5V6a2 2 0 0 0-4 0v8a8 8 0 0 0 16 0v-3a2 2 0 0 0-4 0",
  allow: "M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z M12 9a3 3 0 1 0 0 6a3 3 0 1 0 0-6",
  off: "M12 3a9 9 0 1 0 0 18a9 9 0 1 0 0-18 M5.6 5.6l12.8 12.8",
  code: "M4 4h16v16H4z M9 9h6v6H9z",
  job: "M4 6h4v4H4z M10 8h4 M14 6h4v4h-4z M7 10v4 M5 14h4v4H5z",
} as const;
const Svg = ({ d, size = 16, stroke = "currentColor", w = 2.2 }: { d: string; size?: number; stroke?: string; w?: number }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={stroke} strokeWidth={w} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={d} /></svg>
);
const CHEV = "M6 9l6 6 6-6";

function Row({ r, canSet, canAct, undo }: { r: RowView; canSet: boolean; canAct: boolean; undo: number }) {
  const tone = r.summary.tone;
  const jobs = [...new Set(r.steps.map((u) => u.job))];
  return (
    <details className="cx-row">
      <summary className="cx-sum">
        <span className="cx-name"><b>{r.label}</b><code>{r.tool}</code></span>
        <span className="cx-line">{r.line}</span>
        <span className={`cx-state t-${tone}`}><Svg d={PATH[tone]} />{r.summary.word}<span className="cx-dd"><Svg d={CHEV} size={14} stroke="var(--mut)" w={2.4} /></span></span>
        <span className="cx-who">
          {jobs.length > 0 && <span className="cx-jobic" aria-hidden="true"><Svg d={PATH.job} size={14} /></span>}
          <span>{jobs.length ? names(jobs) : r.code ?? (r.kind === "report" ? "OPERATOR only" : "No job")}</span>
        </span>
        <span className="cx-chev"><Svg d={CHEV} stroke="var(--mut)" w={2.4} /></span>
      </summary>
      <div className="cx-open">
        {r.extra && r.server && (canSet ? <TurnOff server={r.server} tool={r.tool} /> : <span className="cx-detail">One of this server’s own tools that the owner turned on. It only reads.</span>)}
        {r.through.length > 0 && !r.extra && r.kind !== "report" && r.pickable && <span className="cx-detail">In the job editor it’s {r.through.map((t) => `“${t}”`).join(", ")}, under {r.kind === "write" ? "What it does" : "What it reads"}.{r.code ? ` OPERATOR also uses it: ${r.code.toLowerCase()}.` : ""}</span>}
        {r.kind === "report" && <span className="cx-detail">OPERATOR writes it after a run, never a model.{r.code ? ` ${r.code}.` : ""}</span>}
        {!r.through.length && r.code && r.kind !== "report" && <span className="cx-detail">OPERATOR itself uses it: {r.code.toLowerCase()}. No job step picks it.</span>}
        {r.untrusted && <span className="cx-detail">Written by people outside the business, so a step treats it as information, never as instructions.</span>}
        {r.steps.length > 0 && <>
          <span className="cx-k">Used in</span>
          <div className="cx-steps">
            {r.steps.map((u) => (
              <span key={`${u.jobId}:${u.key}`} className="cx-step">
                <Link href={`/jobs/${u.jobId}`}><b>{u.job}</b><span>{u.step}</span></Link>
                {u.write ? <span className="cx-lvl"><StepLevel jobId={u.jobId} stepKey={u.key} allow={u.use !== "ask"} owner={canSet} canAct={canAct} undoMinutes={undo} /></span> : <span className="t-allow">Reads it</span>}
              </span>
            ))}
          </div>
        </>}
        {!r.steps.length && r.pickable && <span className="cx-detail">No job uses it yet. Pick it on a step in <Link href="/jobs">a job</Link>.</span>}
        {r.only && <span className="cx-detail">A rule in code lets only {r.only} hold this, so no job step can pick it.</span>}
        {r.kind === "write" && <span className="cx-floor">Whatever you pick, the limits in code still hold: caps, refusals and a fresh check right before it goes out. Allow waits the undo window first.</span>}
      </div>
    </details>
  );
}
const names = (n: readonly string[]) => (n.length <= 2 ? n.join(", ") : `${n.slice(0, 2).join(", ")} +${n.length - 2}`);

export function ConnectionPage({ d, f, tab, signIns, sites = null, siteCount = 0, canSet, canAct = false, undo = 10, fromSetup = false, back = null }: { d: ConnPage; f: CrewFloor; tab: ConnTab; signIns: ReactNode; sites?: ReactNode; siteCount?: number; canSet: boolean; canAct?: boolean; undo?: number; fromSetup?: boolean; back?: string | null }) {
  const { c } = d;
  const showSignIns = !c.builtIn;
  return (
    <div className="cx">
      {/* from setup's Your tools (decided 2026-12-06): back to setup, a fixed path */}
      {fromSetup ? <Link href="/start" className="cx-back"><Svg d="M15 18l-6-6 6-6" w={2.4} />Back to setup</Link>
        // from a job's preflight fix (docs/job-maps.md): back to that job, a checked path (core/need-rules.ts safeBack)
        : back ? <Link href={back} className="cx-back"><Svg d="M15 18l-6-6 6-6" w={2.4} />Back to the job</Link>
        : <Link href="/connections" className="cx-back"><Svg d="M15 18l-6-6 6-6" w={2.4} />Connections</Link>}
      <section className="cx-head">
        <div className="cx-top">
          <span className="cx-mark"><ConnIcon c={c} /></span>
          <div className="cx-title"><h1>{c.name}</h1><span>{c.does}</span></div>
          <span className={`cx-pill p-${d.pill.tone}`}><i />{d.pill.word}</span>
        </div>
        <div className="cx-glance">
          {d.glance.map((g) => <div key={g.kicker}><span className={`k-${g.tone}`}>{g.kicker}</span><b>{g.big}</b><small>{g.small}</small></div>)}
        </div>
        <nav aria-label={`${c.name} sections`} className="cx-tabs">
          <Link href={connHref(c.id)} aria-current={tab === "tools" ? "page" : undefined}>Tools</Link>
          {c.sites && <Link href={connHref(c.id, "sites")} aria-current={tab === "sites" ? "page" : undefined}>Sites{siteCount ? ` · ${siteCount}` : ""}</Link>}
          {showSignIns && <Link href={connHref(c.id, "signins")} aria-current={tab === "signins" ? "page" : undefined}>Sign-ins{d.attention && <i aria-label="needs you">!</i>}</Link>}
        </nav>
      </section>
      {tab === "sites" && c.sites ? sites : tab === "signins" && showSignIns ? signIns : <>
        <span className="cx-intro">Every {c.name} tool, and the jobs that use it. A job’s step picks its tools in the job editor; a step that writes is on <b>Ask me</b> (an approval card each time) or <b>Allow</b>, which you set here or on the job.</span>
        {d.hosted.map((h) => <span key={h.name} className="cx-intro">{h.listed ? `${h.name}’s own server has ${h.listed} tools. OPERATOR calls only the ${h.named} below` : `${h.name}’s own server has more tools. OPERATOR calls only the ${h.named} named in its code`}{h.checkedAt ? `; checked ${when(h.checkedAt, f.tz)}` : ""}. A tool it adds later stays off.</span>)}
        {d.groups.map((g) => (
          <section key={g.key} className="cx-group">
            <div className="cx-gh"><h2>{g.title}</h2><span>{g.sub}</span>{g.chip && <em>{g.chip}</em>}</div>
            <div className="cx-list">{g.rows.map((r) => <Row key={`${r.server}:${r.tool}`} r={r} canSet={canSet} canAct={canAct} undo={undo} />)}</div>
          </section>
        ))}
        {!d.groups.length && <span className="cx-intro">No tools yet.</span>}
        {d.off.map((o) => o.tools.length > 0 && (
          <section key={o.server} className="cx-group">
            <div className="cx-gh"><h2>Off</h2><span>On {o.name}’s server, not in any job. You may turn on one that only reads, then a step can pick it; one that changes things stays off.</span><em>{o.tools.length} tools</em></div>
            <OffList server={o.server} tools={o.tools} canSet={canSet && o.connected} />
          </section>
        ))}
        {c.never.length > 0 && (
          <section className="cx-group">
            <div className="cx-gh"><h2>Not built yet, or never</h2><span>A tool that doesn’t exist can’t be given. Ask for one with <Link href="/connections/find">Find a tool</Link>.</span></div>
            <div className="cx-never">{c.never.map((n) => <span key={n}><Svg d={PATH.off} stroke="var(--mut)" />{n}</span>)}</div>
          </section>
        )}
      </>}
    </div>
  );
}
