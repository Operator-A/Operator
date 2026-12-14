import { Suspense } from "react";
import Link from "next/link";
import { redirect } from "next/navigation";
import { HARD_RULES } from "@/dashboard/crew";
import { getCrewFloor, type CrewFloor } from "@/dashboard/data";
import { CONNECTIONS, connHref, connOfId, isSetUp, tileChips, type Connection } from "@/dashboard/connections";
import { LockList } from "@/dashboard/components/ui";
import { listCustomServers, mcpStatus } from "@/integrations/mcp";
import { ConnIcon } from "@/dashboard/components/connectionParts";
import { Mark } from "@/dashboard/components/mark";
import { markOfCustom, markOfMaker } from "@/core/connection-marks";
import { AI_KINDS, aiHref } from "@/dashboard/ai-kinds";
import { serverOfToolId } from "@/core/custom-mcp-rules";
import { toolStepUses, type ToolStepUse } from "@/core/jobmaps";
import { aiTiles } from "@/dashboard/components/aiCards";
import { ConnTabs, Legend, LetterIcon, SmallTile, Tile, type TileView } from "@/dashboard/components/connGrid";
import { claudeTaskCount } from "@/core/claude-tasks";

// Every integration at a glance (connections at a glance slice 5, decided 2026-12-05, to the approved mockup's grid
// board): each tile shows what it can do (reads, asks first, hands you) and how many jobs use it, and opens its own page
// (/connections/<id>). Your servers, AI models (/connections/ai/<kind>) and the add form (/connections/add) open
// pages too; the rules in code are one line that opens the list; the database and vault are on Settings › System.

/** Each saved job and the tools its steps hold (reads and the one action each tool step proposes), for "used in N jobs". */
type JobTools = Record<string, string[]>;
const jobTools = (uses: readonly ToolStepUse[]): JobTools => {
  const out: JobTools = {};
  for (const u of uses) out[u.jobId] = [...(out[u.jobId] ?? []), ...u.tools, ...(u.action ? [u.action] : [])];
  return out;
};

function connTile(c: Connection, f: CrewFloor, jobs: JobTools): TileView {
  const ch = tileChips(c, jobs);
  const on = isSetUp(c, f.health);
  return { href: connHref(c.id), name: c.name, sub: c.sub, icon: <ConnIcon c={c} />, on, state: on ? (c.builtIn ? "Built in" : "Set up") : "Not set up", reads: ch.reads, asks: ch.asks, hands: ch.hands, users: ch.users };
}

export default async function Connections({ searchParams }: { searchParams: Promise<{ c?: string; from?: string; s?: string; known?: string; problem?: string; connected?: string; claude?: string; credits?: string; credits_problem?: string }> }) {
  const sp = await searchParams;
  // an old link to a connection (?c=<connection or sign-in>) lands on its own page, keeping the note it carried
  const old = sp.c ? connOfId(sp.c) : null;
  if (old) {
    const q = new URLSearchParams();
    if (old.signIn || sp.problem || sp.connected) q.set("tab", "signins");
    if (sp.problem) q.set("problem", sp.problem.slice(0, 300));
    if (sp.connected) q.set("connected", sp.connected.slice(0, 20));
    if (sp.from === "start") q.set("from", "start");
    redirect(`${connHref(old.id)}${q.size ? `?${q}` : ""}`);
  }
  // old links to a server you added (?s=<id>), the add form (?s=new) and the Claude card (?claude=, ?credits=)
  if (sp.s) {
    const q = new URLSearchParams();
    if (sp.s === "new") { if (sp.known) q.set("known", sp.known.slice(0, 40)); redirect(`/connections/add${q.size ? `?${q}` : ""}`); }
    if (/^c_[a-z0-9]{8}$/.test(sp.s)) {
      if (sp.problem) q.set("problem", sp.problem.slice(0, 300));
      if (sp.connected) q.set("connected", sp.connected.slice(0, 20));
      redirect(`/connections/${sp.s}${q.size ? `?${q}` : ""}`);
    }
  }
  if (sp.claude || sp.credits || sp.credits_problem) {
    const q = new URLSearchParams();
    for (const k of ["claude", "credits", "credits_problem"] as const) if (sp[k]) q.set(k, sp[k]!.slice(0, 200));
    redirect(`${aiHref("claude")}?${q}`);
  }
  // one round (docs/speed.md): the floor and the servers with their statuses; the AI tiles stream in below
  const [f, customs, uses, tasks] = await Promise.all([getCrewFloor(), listCustomServers(), toolStepUses().catch((): ToolStepUse[] => []), claudeTaskCount().catch(() => undefined)]);
  const jobs = jobTools(uses);
  const statuses = await Promise.all(customs.map((c) => mcpStatus(c.id).catch(() => null)));
  const outside = CONNECTIONS.filter((c) => !c.builtIn);
  const ok = outside.filter((c) => isSetUp(c, f.health)).length;
  const grid = (tiles: TileView[]) => <div className="cg-grid">{tiles.map((t) => <Tile key={t.href} t={t} />)}</div>;
  const mine: TileView[] = customs.map((c, i) => {
    const st = statuses[i], on = !!st?.connected && !st.paused, n = Object.keys(c.toolsOn).length;
    const users = Object.keys(jobs).filter((j) => jobs[j].some((t) => serverOfToolId(t) === c.id));
    return { href: `/connections/${c.id}`, name: c.name, sub: st?.paused ? "Paused" : new URL(c.url).host, icon: <Mark m={markOfCustom(c.name, c.url)} size="l" />, on, state: on ? "Connected" : st?.paused ? "Paused" : "Not connected", reads: n, users };
  });
  mine.push({ href: "/connections/add", name: "Add a server by URL", sub: "For a tool not listed here", icon: <LetterIcon text="+" />, on: false, state: "Add", used: "Read-only tools you turn on" });
  return (
    <>
      <div className="cg-head">
        <div><h1 className="h1">Connections</h1><span className="muted">{ok} of {outside.length} set up. Tap one to see what it can do and which jobs use it.</span></div>
        <Link href="/connections/find" className="cg-find"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" aria-hidden="true"><path d="M11 4a7 7 0 1 0 0 14a7 7 0 1 0 0-14 M20 20l-4-4" /></svg>Find a tool</Link>
      </div>
      <ConnTabs on="tools" tools={ok} tasks={tasks} />
      <Legend />
      {grid(outside.map((c) => connTile(c, f, jobs)))}
      <span className="cg-label">Built in</span>
      {/* "Your other agents" reads what agents saved: no job step can pick it (agents are gone, jobs decided 2026-12-12) */}
      {grid(CONNECTIONS.filter((c) => c.builtIn && c.id !== "agents").map((c) => connTile(c, f, jobs)))}
      <span className="cg-label">Your servers</span>
      {grid(mine)}
      <span className="cg-label">AI models</span>
      <Suspense fallback={<div className="cg-grid">{AI_KINDS.map((a) => <SmallTile key={a.kind} href={aiHref(a.kind)} name={a.name} sub="…" on={false} icon={a.maker ? <Mark m={markOfMaker(a.maker)!} size="m" /> : <LetterIcon text={a.kind === "models" ? "+" : "⚡"} />} />)}</div>}>
        <AiRow />
      </Suspense>
      <details className="cg-rules">
        <summary>
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" aria-hidden="true"><path d="M7 11h10a2 2 0 0 1 2 2v6a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2v-6a2 2 0 0 1 2-2z M8 11V7a4 4 0 0 1 8 0v4" /></svg>
          <b>Always on, for every job: {HARD_RULES.length} rules in code</b>
          <span>No sending, paying or posting outside an approval card · See all</span>
        </summary>
        <div className="cg-rules-list"><LockList rules={HARD_RULES} dark /></div>
      </details>
    </>
  );
}

/** The AI models row: each tile's state reads its service, so the row streams in behind the plain tiles. */
async function AiRow() {
  const s = await aiTiles();
  return (
    <div className="cg-grid">
      {AI_KINDS.map((a) => <SmallTile key={a.kind} href={aiHref(a.kind)} name={a.name} sub={s[a.kind].sub} on={s[a.kind].on} icon={a.maker ? <Mark m={markOfMaker(a.maker)!} size="m" /> : <LetterIcon text={a.kind === "models" ? "+" : "⚡"} />} />)}
    </div>
  );
}
