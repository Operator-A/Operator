import Link from "next/link";
import { Mark } from "@/dashboard/components/mark";
import { notFound } from "next/navigation";
import { requireSession } from "@/dashboard/data";
import { packPageData } from "@/dashboard/packMarket";
import { costNote, costWords, packsHref, type DeptPage, type AgentPage } from "@/core/pack-market-rules";
import { fillSeatHref, readSeat } from "@/core/pack-market-view";
import type { Conn, Row } from "@/core/pack-card-rules";
import { atLeast } from "@/core/roles";
import { installDeptPack, installSeatPack, removeUploadedPack } from "@/dashboard/packActions";
import { AddPackButton, FillSeat, PackIcon } from "@/dashboard/components/packMarket";
import { OwnPackTools } from "@/dashboard/components/packFiles";

// A pack's page (docs/packs.md, packs slice 4; approved mockup screens 2 and 3): everything it adds before it's added.
// A department pack's page is its confirm step: Add installs it (owner only) and lands on the new department. An agent
// pack's page lists the open seats it fits; with ?seat=<seat> ("Pages instead of drawers" slice 5) its side is that
// seat's confirm: what it can ask to do as toggles that start off, then Add (owner only). One of the business's own
// packs (packs slice 6) adds a warning and every instruction in full, labelled as the author's words, with Download and
// Remove (the owner) beside it. A community pack (packs slice 7) shows every instruction the same way, says it was
// reviewed and checked again here, and links to its file on GitHub.

const Conns = ({ conns }: { conns: Conn[] }) => conns.length ? <>
  <span className="pk-h6">Connections it reads</span>
  <div className="pk-list">{conns.map((c) => (
    <div key={c.tile} className="pk-li">{c.mark ? <Mark m={c.mark} size="m" /> : <span className={`pk-dot ${c.connected ? "ok" : "warn"}`} />}<span className="t"><b>{c.name}</b>, for {c.gives}<small>{c.sub}</small></span>{!c.connected && <Link href="/connections" className="dp-btn">Connect</Link>}</div>
  ))}</div>
</> : null;
const Rows = ({ rows }: { rows: Row[] }) => <>{rows.map((r) => (
  <div key={`${r.title}${r.rest}`} className="pk-li"><span className="t"><b>{r.title}</b>{r.rest}<small>{r.sub}</small></span>{r.off && <span className="pk-off">{r.off}</span>}</div>
))}</>;
const Hero = ({ p }: { p: DeptPage | AgentPage }) => (
  <div className="pm-hero"><PackIcon letter={p.letter} hue={p.hue} big /><div>
    <h1 className="h1">{p.name}</h1><p>{p.about}</p>
    <div className="pk-meta"><span className="pk-tag">{p.kind === "department" ? "Department pack" : "Agent pack"}</span>{p.own ? <span className="pk-tag warn">{p.own.tag}</span> : p.comm ? <span className="pk-tag acc">Community</span> : <span className="pk-tag">Built in</span>}<span className="pk-tag">Version {p.version}</span><span className="pk-tag">by {p.author}</span></div>
  </div></div>
);
const Source = ({ p, owner }: { p: DeptPage | AgentPage; owner: boolean }) => p.own ? (
  <div className="card pm-side">
    <div className="pm-kv"><span>{p.own.tag.startsWith("Exported") ? "Exported" : "Uploaded"}</span><span>{p.own.added}</span><span>License</span><span>{p.license}</span><span>File</span><span>{p.own.size}</span></div>
    <OwnPackTools id={p.id} file={p.own.file} body={p.own.body} owner={owner} remove={removeUploadedPack} />
  </div>
) : p.comm ? (
  <div className="card pm-side">
    <div className="pm-kv"><span>Source</span><span>Community packs</span>{p.comm.merged && <><span>Merged</span><span>{p.comm.merged}</span></>}{p.comm.kept && <><span>Copy</span><span>Kept in your packs</span></>}<span>License</span><span>{p.license}</span></div>
    <a href={p.comm.href} target="_blank" rel="noopener noreferrer" className="dp-btn">View it on GitHub ↗</a>
  </div>
) : (
  <div className="card pm-side"><div className="pm-kv"><span>Source</span><span>Built into OPERATOR, checked on every release</span><span>License</span><span>{p.license}</span></div></div>
);
/**
 * Every instruction in an own or community pack, in full: the author's words, never run until the owner adds it and
 * puts it on duty. An own pack nobody reviewed says so; a community pack says it was reviewed and checked again here.
 */
const Told = ({ p }: { p: DeptPage | AgentPage }) => { const told = p.own?.told ?? p.comm?.told; return told ? <>
  {p.own ? <div className="pk-box warn"><b>Nobody reviewed this pack.</b> Read what each agent is told below before you add it. Whatever it says, every email is still an approval card, and nothing runs until you put it on duty.</div>
    : <div className="pk-box">Shared by its author in the community packs repo, reviewed and merged by OPERATOR’s maintainers, and checked again here. Its instructions are the author’s words, so they’re shown in full below.</div>}
  <span className="pk-h6">{p.kind === "agent" ? "What the agent is told, in full" : "What each agent is told, in full"}</span>
  {told.map((t) => <div key={t.who} className="pf-told">
    <div className="pf-dir"><span className="lab">Written by the pack’s author</span><b>{t.who} · each run</b><p>{t.job}</p>{t.good && <small>Good result: {t.good}</small>}</div>
    {t.playbook.length > 0 && <div className="pf-dir"><span className="lab">Written by the pack’s author</span><b>{t.who.split(",")[0]} · playbook ({t.playbook.length} step{t.playbook.length === 1 ? "" : "s"})</b><p>{t.playbook.map((x, i) => `${i + 1}. ${x}`).join(" ")}</p></div>}
  </div>)}
</> : null; };

export default async function PackPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ seat?: string }> }) {
  const [{ id }, sp, me] = await Promise.all([params, searchParams, requireSession()]);
  const p = await packPageData(String(id).slice(0, 40));
  if (!p) notFound();
  const owner = atLeast(me.role, "owner");
  // the open seat being filled: only one this pack fits, and only for the owner
  const seatId = readSeat(sp.seat);
  const fill = owner && p.kind === "agent" && !p.cant ? p.fits.find((x) => x.seatId === seatId) ?? null : null;
  return (
    <div className="dp pm">
      <span className="pm-crumb"><Link href="/">Company</Link> › <Link href={packsHref()}>Packs</Link> › {fill ? <><Link href={fillSeatHref(fill.seatId)}>Fill {fill.title}</Link> › </> : null}{p.name}</span>
      <div className="pm-dt">
        <div className="pm-main">
          <Hero p={p} />
          <Told p={p} />
          {p.kind === "department" ? <>
            <span className="pk-h6">Agents</span>
            <div className="pk-list">
              {p.agents.map((a) => <div key={a.name} className="pk-li"><span className="t"><b>{a.name}</b>, {a.role}<small>{a.sub}</small></span><span className="pk-off">Off duty</span></div>)}
              {p.seats.map((r) => <div key={r.title} className="pk-li"><span className="t"><b>{r.title}</b>, open seat<small>Fill it later from an agent pack, or ask the head to hire</small></span></div>)}
            </div>
            <span className="pk-h6">Its Overview page</span>
            {p.cells ? <div className="card pm-mini">{p.cells.flat().map((c, i) => <div key={i} className={`s${c.span}${c.big ? " tall" : ""}`}>{c.name}</div>)}</div>
              : <div className="pk-box">The usual department Overview: the report, runs and spend.</div>}
            {(p.chains.length > 0 || p.goals.length > 0) && <><span className="pk-h6">Chains and goals</span><div className="pk-list"><Rows rows={[...p.chains, ...p.goals]} /></div></>}
            <Conns conns={p.conns} />
          </> : <>
            <span className="pk-h6">The agent</span>
            <div className="pk-list"><div className="pk-li"><span className="t"><b>{p.agent.name}</b>, {p.agent.role}<small>{p.agent.sub}</small></span><span className="pk-off">Off duty</span></div></div>
            {p.suggests.length > 0 && <><span className="pk-h6">Can ask for (all start off)</span><div className="pk-list">{p.suggests.map((x) => (
              <div key={x.id} className="pk-li"><span className="t"><b>{x.label}</b><small>You turn it on when you add it, or later on its page. Each one is a draft for your OK.</small></span></div>
            ))}</div></>}
            {p.skills.length > 0 && <><span className="pk-h6">Skills it brings</span><div className="pk-list">{p.skills.map((x) => (
              <div key={x.title} className="pk-li"><span className="t"><b>{x.title}</b><small>{x.when} Added to your library, on for this agent. A skill is words: it gives no tool or action.</small></span></div>
            ))}</div></>}
            <Conns conns={p.conns} />
          </>}
        </div>
        <div className="pm-aside">
          <div className="card pm-side">
            <span className="pk-h6">Once it’s on duty</span>
            <div className="pm-cost">{costWords(p.cost)}</div>
            <span className="pm-note">{costNote(p.cost, p.kind === "department" ? p.costWho : p.agent.name)}</span>
            {p.cant && <div className="pk-box warn">{p.cant}</div>}
            {p.kind === "department" && !p.cant && <>
              {p.have && <div className="pk-box">{p.have}</div>}
              {owner ? <AddPackButton id={p.id} name={p.name} install={installDeptPack} /> : <span className="pm-note">Only the owner can add a pack.</span>}
            </>}
            {fill && p.kind === "agent" && <FillSeat key={fill.seatId} pack={{ id: p.id, name: p.name, can: p.suggests }} seat={{ id: fill.seatId, title: fill.title, dept: fill.dept, deptId: fill.deptId, head: fill.head }} install={installSeatPack} />}
            {p.kind === "agent" && !p.cant && !fill && <>
              <span className="pk-h6">Open seats it fits</span>
              {p.fits.length ? <div className="pk-list">{p.fits.map((x) => (
                <div key={x.seatId} className="pk-li"><span className="t"><b>{x.title}</b><small>{x.dept}{x.head ? `, under ${x.head}` : ""}</small></span>{owner && <Link href={fillSeatHref(x.seatId, p.id)} className="dp-btn dark">Fill</Link>}</div>
              ))}</div> : <span className="pm-note">No open seat fits yet. Add a seat to a department, or ask a head to hire.</span>}
              {p.fits.length > 0 && <span className="pm-note">{owner ? "Fill asks what it can do, then adds it to that seat, off duty." : "Only the owner can fill a seat from a pack."}</span>}
            </>}
          </div>
          <Source p={p} owner={owner} />
        </div>
      </div>
    </div>
  );
}
