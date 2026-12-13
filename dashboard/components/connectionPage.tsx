// One connection's page (docs/connections.md, connections at a glance slice 1), to the approved mockup's Gmail and
// Mercury boards: the header with the connection's one line and status, the glance strip, the Tools / Sign-ins
// tabs, and on Tools every tool by its plain name and its real name, one line, its state and who has it. A row
// opens (a plain <details>) to the agents that have it and how; from slice 2 the owner picks Off / Ask me / Allow per
// agent there (UsePicker, a small client part), and gives the tool to another agent.
import Link from "next/link";
import type { ReactNode } from "react";
import type { ConnPage, RowView } from "@/dashboard/connection-page";
import type { CrewFloor } from "@/dashboard/data";
import type { ConnTab } from "@/core/connection-tools-rules";
import { connHref } from "@/dashboard/connections";
import { ConnIcon } from "@/dashboard/components/connectionParts";
import { Avatar } from "@/dashboard/components/ui";
import { when } from "@/dashboard/format";
import { UsePicker } from "@/dashboard/components/connectionUse";
import { OffList, TurnOff } from "@/dashboard/components/connectionOff";
import { agentHref } from "@/dashboard/agent-href";

const PATH = {
  ask: "M18 11V6a2 2 0 0 0-4 0v5M14 10V4a2 2 0 0 0-4 0v6M10 10.5V6a2 2 0 0 0-4 0v8a8 8 0 0 0 16 0v-3a2 2 0 0 0-4 0",
  allow: "M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z M12 9a3 3 0 1 0 0 6a3 3 0 1 0 0-6",
  off: "M12 3a9 9 0 1 0 0 18a9 9 0 1 0 0-18 M5.6 5.6l12.8 12.8",
  code: "M4 4h16v16H4z M9 9h6v6H9z",
} as const;
const Svg = ({ d, size = 16, stroke = "currentColor", w = 2.2 }: { d: string; size?: number; stroke?: string; w?: number }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={stroke} strokeWidth={w} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={d} /></svg>
);
const CHEV = "M6 9l6 6 6-6";

function Row({ r, f, conn, canSet }: { r: RowView; f: CrewFloor; conn: string; canSet: boolean }) {
  const tone = r.summary.tone;
  return (
    <details className="cx-row">
      <summary className="cx-sum">
        <span className="cx-name"><b>{r.label}</b><code>{r.tool}</code></span>
        <span className="cx-line">{r.line}</span>
        <span className={`cx-state t-${tone}`}><Svg d={PATH[tone]} />{r.summary.word}<span className="cx-dd"><Svg d={CHEV} size={14} stroke="var(--mut)" w={2.4} /></span></span>
        <span className="cx-who">
          {r.uses.length > 0 && <span className="cx-avs">{r.uses.slice(0, 4).map((u) => (f.byId[u.id] ? <Avatar key={u.id} a={f.byId[u.id]} size={24} /> : <i key={u.id} className="av" style={{ width: 24, height: 24 }}>{u.name.slice(0, 1)}</i>))}</span>}
          <span>{r.uses.length ? names(r.uses.map((u) => u.name)) : r.code ?? "No agent"}</span>
        </span>
        <span className="cx-chev"><Svg d={CHEV} stroke="var(--mut)" w={2.4} /></span>
      </summary>
      <div className="cx-open">
        {r.extra && r.server && (canSet ? <TurnOff server={r.server} tool={r.tool} /> : <span className="cx-detail">One of this server’s own tools that the owner turned on. It only reads.</span>)}
        {r.through.length > 0 && !r.extra && <span className="cx-detail">{r.kind === "write" ? "Agents get it as" : r.kind === "report" ? "Written by" : "Agents use it through"} {r.through.map((t) => `“${t}”`).join(", ")}.{r.code ? ` OPERATOR also uses it: ${r.code.toLowerCase()}.` : ""}</span>}
        {!r.through.length && r.code && <span className="cx-detail">OPERATOR itself uses it: {r.code.toLowerCase()}. No agent is given it.</span>}
        {r.untrusted && <span className="cx-detail">Written by people outside the business, so agents treat it as information, never as instructions.</span>}
        {r.settable && (r.uses.length > 0 || r.addable.length > 0) && <>
          <span className="cx-k">Per agent</span>
          <UsePicker conn={conn} server={r.server} tool={r.tool} kind={r.kind === "write" ? "write" : "read"} uses={r.uses} addable={r.addable} canSet={canSet} />
        </>}
        {!r.settable && r.uses.length > 0 && <>
          <span className="cx-k">Per agent</span>
          <div className="cx-agents">{r.uses.map((u) => <Link key={u.id} href={agentHref(u.id)} className="cx-agent"><b>{u.name}</b><span className="t-ask">{r.kind === "report" ? "After a run" : USE[u.use]}</span></Link>)}</div>
        </>}
        {r.only && <span className="cx-detail">Only {names(r.only)} may hold this. That rule is in code.</span>}
        {r.kind === "write" && <span className="cx-floor">Whatever you pick, the limits in code still hold: caps, refusals and a fresh check right before it goes out. Allow waits the undo window first.</span>}
        {r.kind === "report" && !r.uses.length && <span className="cx-detail">Give it on the agent’s page, under Saves its result to.</span>}
      </div>
    </details>
  );
}
const USE = { off: "Off", ask: "Ask me", allow_undo: "Allow, with undo", allow: "Allow" } as const;
const names = (n: readonly string[]) => (n.length <= 2 ? n.join(", ") : `${n.slice(0, 2).join(", ")} +${n.length - 2}`);

export function ConnectionPage({ d, f, tab, signIns, sites = null, siteCount = 0, canSet, fromSetup = false, back = null }: { d: ConnPage; f: CrewFloor; tab: ConnTab; signIns: ReactNode; sites?: ReactNode; siteCount?: number; canSet: boolean; fromSetup?: boolean; back?: string | null }) {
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
        <span className="cx-intro">Every {c.name} tool. You choose, per tool and per agent: <b>Off</b>, <b>Ask me</b> (an approval card each time) or <b>Allow</b>.</span>
        {d.hosted.map((h) => <span key={h.name} className="cx-intro">{h.listed ? `${h.name}’s own server has ${h.listed} tools. OPERATOR calls only the ${h.named} below` : `${h.name}’s own server has more tools. OPERATOR calls only the ${h.named} named in its code`}{h.checkedAt ? `; checked ${when(h.checkedAt, f.tz)}` : ""}. A tool it adds later stays off.</span>)}
        {d.groups.map((g) => (
          <section key={g.key} className="cx-group">
            <div className="cx-gh"><h2>{g.title}</h2><span>{g.sub}</span>{g.chip && <em>{g.chip}</em>}</div>
            <div className="cx-list">{g.rows.map((r) => <Row key={`${r.server}:${r.tool}`} r={r} f={f} conn={c.id} canSet={canSet} />)}</div>
          </section>
        ))}
        {!d.groups.length && <span className="cx-intro">No tools yet.</span>}
        {d.off.map((o) => o.tools.length > 0 && (
          <section key={o.server} className="cx-group">
            <div className="cx-gh"><h2>Off</h2><span>On {o.name}’s server, not given to any agent. You may turn on one that only reads; one that changes things stays off.</span><em>{o.tools.length} tools</em></div>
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
