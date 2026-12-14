import "server-only";
// One connection's page (docs/connections.md, connections at a glance, decided 2026-12-05): every tool its sign-ins
// reach, which jobs' steps use each and how, and the glance strip above them. Read in one parallel round (docs/speed.md):
// the saved jobs, the stored levels and each sign-in's status. Agents are gone (jobs, decided 2026-12-12): a step picks
// its tools in the job editor, and a step that writes is on Ask me or Allow (its doer's level, set here or on the job's
// page through the same owner action); the gateway's floor holds at every level.
import { TOOL_LIST } from "@/core/tools/catalog";
import type { ToolDef } from "@/core/tools/types";
import { effectiveLevel } from "@/core/trust-rules";
import { listTrust } from "@/core/trust";
import { MCP_SERVERS, type McpId } from "@/core/mcp-rules";
import { hostedExtras, mcpStatus, type HostedExtras, type McpStatus } from "@/integrations/mcp";
import { hostedDefs } from "@/core/tools/custom";
import { hostedToolId, isExtraServer, isHostedToolId, offList, type OffTool } from "@/core/hosted-tool-rules";
import { namesLine, serverRows, signInsOf, summarize, type Summary, type ToolRowData, levelUse, type Use } from "@/core/connection-tools-rules";
import { connOf, isSetUp, type Connection } from "./connections";
import type { CrewFloor } from "./data";
import { toolStepUses, type ToolStepUse } from "@/core/jobmaps";

/** One job step that uses the tool, and how: a read is always on for it; a write runs at its doer's level. */
export interface StepUse { jobId: string; job: string; key: string; step: string; use: Use; write: boolean }
export interface RowView extends ToolRowData {
  /** The jobs' steps that use it, and how. */
  steps: StepUse[];
  summary: Summary;
  /** The step tools it is picked as in the job editor, by their labels. */
  through: string[];
  /** A rule in code lets only these named seats hold it, so no job step may (words, e.g. "the Bookkeeper and CFO agents"). */
  only: string | null;
  /** Text from outside the business: information, never instructions. */
  untrusted: boolean;
  /** A step can pick it in the job editor: a read or a write the catalog offers to any step. */
  pickable: boolean;
  /** One of a hosted server's own tools the owner turned on (slice 4b): the row offers Turn off. */
  extra: boolean;
}
export interface GroupView { key: "write" | "report" | "read"; title: string; sub: string; chip: string | null; rows: RowView[] }
export interface GlanceTile { kicker: string; big: string; small: string; tone: "ask" | "allow" | "plain" }
export interface ConnPage {
  c: Connection;
  setUp: boolean;
  /** "Set up · <account>", "Paused", "Not set up". */
  pill: { word: string; tone: "ok" | "off" | "paused" };
  /** A sign-in needs the owner: the Sign-ins tab gets a mark. */
  attention: boolean;
  glance: GlanceTile[];
  groups: GroupView[];
  /** Hosted servers (their own sign-in page): how many tools code calls on them, and how many the server has. */
  hosted: { name: string; named: number; listed: number; checkedAt: string | null }[];
  /** A hosted server's other tools, Off until the owner turns a read-only one on (slice 4b). */
  off: { server: McpId; name: string; tools: OffTool[]; connected: boolean }[];
}

const CATALOG = new Map(TOOL_LIST.map((t) => [t.id, t]));
const firstSentence = (s: string) => (s.match(/^.*?[.!?](\s|$)/)?.[0] ?? s).trim();

/** The account a sign-in reached, where its saved settings say it. */
function accountOf(s: McpStatus | null): string | null {
  const v = s?.settings ?? {};
  return v.mailbox || v.company || v.business || v.accounts || null;
}

/** Rows for a connection with no sign-in (built in, email, the web): its catalog tools, reads and what it hands you. */
function catalogRows(c: Connection): ToolRowData[] {
  // a write (Fill and send a form, on Web) comes first, like a sign-in's write tools
  const list = TOOL_LIST.filter((t) => connOf(t) === c.id).sort((a, b) => Number(b.kind === "action") - Number(a.kind === "action"));
  const kind = (t: ToolDef) => (t.kind === "action" ? "write" as const : t.kind === "report" ? "report" as const : "read" as const);
  return list.map((t) => ({ server: null, tool: t.id, kind: kind(t), label: t.label, line: firstSentence(t.detail), by: [t.id] }));
}

/** The named seats a fixed action is held to, in words. */
const SEAT_WORDS: Readonly<Record<string, string>> = { bookkeeper: "Bookkeeper", cfo: "CFO", wholesale_hunter: "lead finder" };
export const seatWords = (a: readonly string[]) => (a.length ? `the ${a.map((x) => SEAT_WORDS[x] ?? x).join(" and ")} agent${a.length > 1 ? "s" : ""}` : "no one");

/** `floor` is the crew floor's promise (time zone and health), so the floor, the jobs, the levels and the statuses read in one round. */
export async function connPage(c: Connection, floor: Promise<CrewFloor>): Promise<ConnPage> {
  const signIns = signInsOf(c);
  const [f, jobs, trust, statuses, extraList] = await Promise.all([
    floor,
    toolStepUses().catch((): ToolStepUse[] => []),
    listTrust(),
    Promise.all(signIns.map(async (id) => [id, await mcpStatus(id).catch(() => null)] as const)),
    Promise.all(signIns.filter(isExtraServer).map(async (id) => [id, await hostedExtras(id).catch(() => null)] as const)),
  ]);
  const status = new Map<McpId, McpStatus | null>(statuses);
  const extras = new Map<McpId, HostedExtras | null>(extraList);
  // the extra tools the owner turned on are read rows like any other, given through their own built tool
  const extraDefs = new Map<string, ToolDef>();
  for (const [id, x] of extras) if (x) for (const d of hostedDefs(id, x)) extraDefs.set(d.id, d);
  const defOf = (id: string) => CATALOG.get(id) ?? extraDefs.get(id);
  const level = new Map(trust.map((r) => [`${r.agent_id}:${r.tool}`, r.level]));
  const raw: ToolRowData[] = [
    ...(signIns.length && c.toolRows !== "catalog" ? serverRows(signIns, TOOL_LIST) : catalogRows(c)),
    ...[...extras].flatMap(([id, x]) => (x ? Object.keys(x.on).flatMap((name): ToolRowData[] => {
      const d = extraDefs.get(hostedToolId(id, name) ?? "");
      return d ? [{ server: id, tool: name, kind: "read", label: d.label, line: x.on[name].line, by: [d.id] }] : [];
    }) : [])),
  ];

  const rows: RowView[] = raw.map((r) => {
    const defs = r.by.map(defOf).filter((t): t is ToolDef => !!t);
    const ids = new Set(defs.map((t) => t.id));
    const steps: StepUse[] = [];
    for (const s of jobs) {
      if (r.kind === "write") {
        const def = s.action && ids.has(s.action) ? defs.find((t) => t.id === s.action) : null;
        // a write runs at the level its doer holds for the action (core/trust-rules.ts); a step not saved yet asks
        if (def) steps.push({ jobId: s.jobId, job: s.job, key: s.key, step: s.step, write: true, use: levelUse(effectiveLevel(s.doer && def.becomes ? level.get(`${s.doer}:${def.becomes}`) : undefined)) });
      } else if (r.kind === "read" && s.tools.some((t) => ids.has(t))) steps.push({ jobId: s.jobId, job: s.job, key: s.key, step: s.step, write: false, use: "allow" });
    }
    const restricted = [...new Set(defs.flatMap((t) => (Array.isArray(t.agents) && t.agents.length ? t.agents : [])))];
    const pickable = defs.some((t) => (r.kind === "write" ? t.kind === "action" && t.agents === "granted" : r.kind === "read" && (t.kind === "read" || t.kind === "calculate")));
    return {
      ...r, steps,
      // "for some steps" only when the steps that use it differ; which ones is shown beside
      summary: summarize(steps.map((u) => u.use), r.code, r.kind === "report"),
      through: defs.map((t) => t.label),
      only: restricted.length && !pickable ? seatWords(restricted) : null,
      untrusted: defs.some((t) => !t.trusted),
      pickable,
      extra: r.by.some(isHostedToolId),
    };
  });

  const chip = (kind: RowView["kind"]) => {
    const names = [...new Set(rows.filter((r) => r.kind === kind && r.server).map((r) => MCP_SERVERS[r.server!].name))];
    return names.length ? names.join(" · ") : null;
  };
  const groups: GroupView[] = [
    { key: "write" as const, title: "Write tools", sub: `Change something in ${c.name}. Each waits for your tap unless you said otherwise.`, chip: chip("write"), rows: rows.filter((r) => r.kind === "write") },
    { key: "report" as const, title: "Reports it writes", sub: "Code writes these after a run, never a model.", chip: chip("report"), rows: rows.filter((r) => r.kind === "report") },
    { key: "read" as const, title: "Read-only tools", sub: `Look only. Nothing in ${c.name} changes.`, chip: chip("read"), rows: rows.filter((r) => r.kind === "read") },
  ].filter((g) => g.rows.length);

  // which jobs use the connection's tools of a kind
  const who = (kind: RowView["kind"]) => [...new Set(rows.filter((r) => r.kind === kind).flatMap((r) => r.steps.map((u) => u.job)))];
  const writes = rows.filter((r) => r.kind === "write"), reads = rows.filter((r) => r.kind === "read"), reports = rows.filter((r) => r.kind === "report");
  const asks = writes.some((r) => r.steps.some((u) => u.use === "ask"));
  const off = [...extras].flatMap(([id, x]) => (x && x.listed.length ? [{ server: id, name: MCP_SERVERS[id].name, tools: offList(id, x.listed, x.on), connected: !!status.get(id)?.connected }] : []));
  const offCount = off.reduce((n, o) => n + o.tools.length, 0);
  const glance: GlanceTile[] = [
    writes.length
      ? { kicker: "Write tools", big: `${writes.length}, ${asks || !who("write").length ? "need your approval" : "allowed"}`, small: who("write").length ? `Used in ${namesLine(who("write"))}.` : "No job uses one yet.", tone: "ask" }
      : reports.length
        ? { kicker: "Reports", big: `${reports.length} after a run`, small: "OPERATOR writes these, never a model.", tone: "ask" }
        : { kicker: "Write tools", big: "None", small: `Nothing here can change ${c.name}.`, tone: "plain" },
    { kicker: "Read-only tools", big: who("read").length ? `${reads.length}, read in ${namesLine(who("read"), 1)}` : `${reads.length}, no job yet`, small: reads.slice(0, 3).map((r) => r.label).join(", ") || "None", tone: "allow" },
    offCount
      ? { kicker: "Off", big: `${offCount} of ${namesLine(off.map((o) => o.name))}’s tools`, small: `On its own server, not in any job. You may turn on ones that only read, here or in a job’s step.`, tone: "plain" }
      : { kicker: "Always on", big: c.floor.title, small: c.floor.line, tone: "plain" },
  ];

  const sts = signIns.map((id) => status.get(id) ?? null);
  const paused = sts.some((s) => s?.paused);
  const setUp = isSetUp(c, f.health);
  const account = sts.map(accountOf).find(Boolean) ?? null;
  const pill = paused ? { word: "Paused", tone: "paused" as const } : setUp ? { word: c.builtIn ? "Built in" : account ? `Set up · ${account}` : "Set up", tone: "ok" as const } : { word: "Not set up", tone: "off" as const };
  const hosted = signIns.filter((id) => MCP_SERVERS[id].auth === "oauth").map((id) => {
    const x = extras.get(id);
    return { name: MCP_SERVERS[id].name, named: MCP_SERVERS[id].readTools.length + MCP_SERVERS[id].writeTools.length + (x ? Object.keys(x.on).length : 0), listed: x?.listed.length ?? 0, checkedAt: status.get(id)?.toolsCheckedAt ?? null };
  });
  return { c, setUp, pill, attention: paused || (setUp && sts.some((s) => s && !s.connected)), glance, groups, hosted, off };
}
