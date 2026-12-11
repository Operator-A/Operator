// The Inbox's one read round (docs/inbox.md, inbox slice 1): every approval card, chain OK, hand-off plan, proposal,
// trust offer, action going out on Allow, approved change not applied yet and FYI, as InboxCards
// (dashboard/inbox-rules.ts), with the rows behind them so each detail can draw its own card. Read in one parallel
// round; nothing here decides anything.
import { readOpsOnce } from "@/core/ops";
import { getApprovals, getChainOks, type ApprovalItem, type ApprovalsView, type Floor } from "./data";
import { waitingAsks, type AskView } from "@/core/handoffs";
import { listProposals, type Proposal } from "@/core/proposals";
import { trustView, type TrustView } from "./trust";
import { writeBlocker } from "@/core/gateway";
import { controlsOn } from "./session";
import { alerting, needs } from "./needs";
import { deptOf } from "@/core/org-rules";
import { companySeat } from "@/core/org";
import { loadDeptDrafts, loadHandbookRows } from "@/core/handbook";
import { HANDBOOK_HREF, draftsOf, handbookNeedLine, waitingRows } from "@/core/handbook-rules";
import { KIND_WORDS } from "@/core/proposal-rules";
import type { OkCard } from "@/core/chain-ok-rules";
import { DONE_DAYS, approvalExpiry, canMarkDone, doneKey, planExpiry, type FyiAbout, type InboxCard } from "./inbox-rules";
import { db } from "@/core/db";
import { allOpenQuestions } from "@/core/questions";
import type { QuestionRow } from "@/core/question-rules";
import { when } from "./format";
import { billing, hireCost } from "./cost";
import { monthWords, usd, type Billing } from "@/core/cost-rules";
import { peopleOf } from "@/core/department-rules";
import { projectInbox, type ProjectInboxItem } from "@/core/projects";
import { planViewOf, type PlanView } from "./projects";
import { planTitle } from "@/core/project-rules";
import { LEARNED_HREF, learnedCard, lessonsToLook, whoLine } from "@/core/learning-rules";

/** What a hire or a new department would cost a month, worked out in code for its card (card 156). */
function costOf(p: Proposal, bill: Billing | null): string | null {
  if (!bill) return null;
  if (p.payload.kind === "hire") return monthWords(hireCost(p.payload, bill).byHand);
  if (p.payload.kind === "department") {
    const people = peopleOf(p.payload.draft);
    return `${usd(people.reduce((t, x) => t + hireCost(x, bill).daily.month, 0))} a month if each of ${people.length} runs daily`;
  }
  return null;
}

export interface InboxData {
  cards: InboxCard[];
  view: ApprovalsView | null;
  approvals: Record<string, ApprovalItem>;
  plans: Record<string, AskView>;
  oks: Record<string, OkCard>;
  proposals: Record<string, Proposal>;
  /** Projects' plans waiting for Go and tasks waiting in Check (projects slice 2), by card ref, with a plan's card words. */
  projects: Record<string, ProjectInboxItem & { planView?: PlanView }>;
  /** Questions agents asked (inbox slice 2), by id. */
  questions: Record<string, QuestionRow>;
  trust: TrustView;
  /** Why approving records a decision but writes nothing yet (real runs off, a sign-in missing), or null. */
  blocker: string | null;
  controls: boolean;
  chief: string;
  /** Departments on the chart, for the picker. */
  depts: { id: string; name: string }[];
  /** A hire or department proposal's month, by proposal id. */
  propCost: Record<string, string>;
  /** The Ops check's counts, for Today's line; null when it can't be read. */
  ops: { fix: number; look: number } | null;
  /** Proposals already decided, for History. */
  decidedProps: Proposal[];
  /** Each FYI that can be marked done, by card id: its key (dashboard/inbox-rules.ts doneKey). */
  doneKeys: Record<string, string>;
  /** FYIs marked done in the last 30 days, newest first, for History's Undo. */
  done: { key: string; title: string; at: string }[];
  /** Lessons on this week's Monday card (docs/learning.md, slice 3), for the Learned chip; 0 with no card. */
  learnedOn: number;
  /** Charges waiting on a receipt photo, for that FYI's card. */
  photos: { date: string; merchant: string; amount_usd: number }[];
}

const NO_TRUST = (e: unknown): TrustView => ({ offers: [], scheduled: [], lines: [], undoMinutes: 30, problem: e == null ? null : e instanceof Error ? e.message : String(e) });

/**
 * Everything in the Inbox. `full` is the Inbox page: History and levels, receipt links, trust offers and what goes out on
 * Allow, why approving can't write yet, and costs. Today's strip reads only the cards that can reach its top three.
 */
export async function loadInbox(f: Floor, full = true): Promise<InboxData> {
  const org = f.chart;
  const controls = controlsOn();
  const [view, oks, plans, props, trust, blocker, hbRows, deptDrafts, bill, asked, doneRows, photos, proj, ops] = await Promise.all([
    getApprovals(full).catch(() => null),
    getChainOks().then((x) => x ?? []).catch(() => [] as OkCard[]),
    waitingAsks().catch(() => [] as AskView[]),
    // pending ones on their own, so a busy history never pushes a waiting one out
    Promise.all([listProposals(["pending"], 60), full ? listProposals(["accepted", "declined", "built", "failed"], 20) : Promise.resolve([])]).then(([p, d]) => (p ? [...p, ...(d ?? [])] : null)).catch(() => null),
    full ? trustView().catch(NO_TRUST) : Promise.resolve(NO_TRUST(null)),
    !full ? Promise.resolve(null) : !controls ? Promise.resolve("Real runs are off on this OPERATOR") : writeBlocker().catch(() => null),
    loadHandbookRows().catch(() => null),
    loadDeptDrafts().catch(() => ({} as Awaited<ReturnType<typeof loadDeptDrafts>>)),
    full ? billing().catch(() => null) : Promise.resolve(null),
    allOpenQuestions().catch(() => [] as QuestionRow[]),
    // FYIs marked done (decided 2026-12-09); none until that migration is applied. The Ops check's Not now rows (`ops:`) stay out
    db().from("inbox_done").select("card_key, title, done_at").not("card_key", "like", "ops:%").gt("done_at", new Date(f.now - DONE_DAYS * 864e5).toISOString()).order("done_at", { ascending: false }).limit(300)
      .then((x) => (x.error ? [] : (x.data ?? []) as { card_key: string; title: string; done_at: string }[]), () => []),
    // read for the Today strip too, so a receipt FYI marked done has the same key on both
    f.photosWaiting ? db().from("expense_docs").select("date, merchant, amount_usd").eq("status", "needs_photo").order("date", { ascending: false }).limit(20)
      .then((x) => (x.data ?? []).map((d) => ({ date: String(d.date), merchant: String(d.merchant), amount_usd: Number(d.amount_usd) })), () => []) : Promise.resolve([]),
    // projects (slice 2): plans waiting for Go and tasks waiting in Check; none until those migrations are applied
    projectInbox().catch(() => [] as ProjectInboxItem[]),
    // the Ops check (docs/ops.md, slice 2): one FYI per Fix-now row, read once per request with Activity and Today
    readOpsOnce().catch(() => null),
  ]);
  const pendingAll = view ? [...view.pending, ...view.withLead] : [];
  const deptName = (id: string | null | undefined) => (id ? org?.departments.find((d) => d.id === id)?.name ?? null : null);
  const agentDept = (aid: string | null) => (aid && org ? deptOf(org, aid)?.id ?? null : null);
  const nameOf = (aid: string | null) => (aid ? f.byId[aid]?.name ?? view?.names[aid] ?? aid : "OPERATOR");
  const seat = org ? companySeat(org) : null;
  const chief = (seat?.holder === "agent" && seat.agentId && f.byId[seat.agentId]?.name) || "Avery";
  const card = (c: Omit<InboxCard, "dept"> & { dept?: string }): InboxCard => ({ ...c, dept: c.dept ?? deptName(c.deptId) ?? "Company" });
  const hours = view?.staleHours ?? 72;
  const cards: InboxCard[] = [];

  for (const i of view?.pending ?? []) {
    cards.push(card({ id: `ap_${i.id}`, kind: "approve", source: "approval", ref: i.id, agentId: i.agent_id, who: nameOf(i.agent_id), deptId: i.department_id, title: i.title, createdAt: i.created_at, expiresAt: approvalExpiry(i.created_at, hours), tool: i.tool }));
  }
  // drafts still with their lead aren't the owner's yet: an FYI they can decide now anyway (department slice 4)
  for (const i of view?.withLead ?? []) {
    const lead = i.reviewer_agent_id ? nameOf(i.reviewer_agent_id) : "The lead";
    cards.push(card({ id: `ap_${i.id}`, kind: "fyi", source: "approval", ref: i.id, agentId: i.agent_id, who: nameOf(i.agent_id), deptId: i.department_id, title: i.title, createdAt: i.created_at, expiresAt: null, tool: i.tool, about: "draft_with_lead", line: `${lead} checks it first · you can decide it now` }));
  }
  for (const a of plans) {
    // a team's plan inside an ask already working is an FYI: the red count is asks waiting for Go (getCounts)
    cards.push(card({ id: `pl_${a.id}`, kind: a.state === "waiting_ok" ? "approve" : "fyi", source: "plan", ref: a.id, agentId: a.agentId, who: nameOf(a.agentId), deptId: agentDept(a.agentId), title: `Plan: ${a.question}`.slice(0, 160), createdAt: a.createdAt, expiresAt: a.state === "waiting_ok" ? planExpiry(a.createdAt) : null, about: "plan", line: "A team’s plan inside a running ask" }));
  }
  // questions agents asked (inbox slice 2): Answer cards, red until answered or they take their default
  for (const q of asked) {
    cards.push(card({ id: `qu_${q.id}`, kind: "answer", source: "question", ref: q.id, agentId: q.agent_id, who: nameOf(q.agent_id), deptId: agentDept(q.agent_id), title: q.question, createdAt: q.created_at, expiresAt: Date.parse(q.expires_at), takes: q.options[q.default_choice] }));
  }
  // projects (slice 2): the owner agent's plan (Go or Not now) and each task waiting in Check (Done or Send back), both red
  const projects: InboxData["projects"] = {};
  for (const x of proj) {
    if (x.kind === "plan" && x.plan) {
      projects[x.id] = { ...x, planView: planViewOf(f, x.plan, x.ownerAgent) };
      cards.push(card({ id: `pp_${x.id}`, kind: "approve", source: "project", ref: x.id, agentId: x.ownerAgent, who: nameOf(x.ownerAgent), deptId: x.deptId, title: `${planTitle(nameOf(x.ownerAgent), x.plan.tasks.length)} · ${x.project}`.slice(0, 160), createdAt: x.createdAt, expiresAt: planExpiry(x.createdAt) }));
    } else if (x.task) {
      projects[x.id] = x;
      cards.push(card({ id: `pc_${x.id}`, kind: "approve", source: "project", ref: x.id, agentId: x.task.agent_id, who: nameOf(x.task.agent_id), deptId: x.deptId, title: `Check: ${x.task.title}`.slice(0, 160), createdAt: x.createdAt, expiresAt: null, line: `${x.project} · finished ${when(x.createdAt, f.tz)}` }));
    }
  }
  for (const c of oks) {
    cards.push(card({ id: `ok_${c.id}`, kind: "approve", source: "chain", ref: c.id, agentId: null, who: c.chainName, deptId: c.dept, title: c.note ?? `Approve ${c.fromName}’s result to go on`, createdAt: c.createdAt, expiresAt: Date.parse(c.dueAt) }));
  }
  const pendingProps = (props ?? []).filter((p) => p.state === "pending");
  for (const p of pendingProps) {
    const who = p.from_agent ? nameOf(p.from_agent) : p.source === "claude" ? "Claude" : "You";
    cards.push(card({ id: `pr_${p.id}`, kind: "approve", source: "proposal", ref: p.id, agentId: p.from_agent, who, deptId: p.department_id, title: p.title, createdAt: p.created_at, expiresAt: null, tool: p.kind, line: `${KIND_WORDS[p.kind] ?? "Proposal"} · ${when(p.created_at, f.tz)}` }));
  }
  for (const o of trust.offers) {
    cards.push(card({ id: `of_${o.agentId}~${o.tool}`, kind: "fyi", source: "offer", ref: `${o.agentId}~${o.tool}`, agentId: o.agentId, who: nameOf(o.agentId), deptId: agentDept(o.agentId), title: "OPERATOR suggests Allow", createdAt: new Date(f.now).toISOString(), expiresAt: null, tool: o.tool, about: "offer", line: "28 of the last 30 went through unedited" }));
  }
  for (const a of trust.scheduled) {
    cards.push(card({ id: `sc_${a.id}`, kind: "fyi", source: "scheduled", ref: a.id, agentId: a.agentId, who: a.name, deptId: agentDept(a.agentId), title: `${a.label}: going out on Allow`, createdAt: new Date(f.now).toISOString(), expiresAt: null, about: "scheduled", line: `Goes out after ${when(a.executeAfter, f.tz)} · undo window` }));
  }
  for (const i of view?.waiting ?? []) {
    cards.push(card({ id: `wt_${i.id}`, kind: "fyi", source: "waiting", ref: i.id, agentId: i.agent_id, who: nameOf(i.agent_id), deptId: i.department_id, title: `Approved, not applied yet: ${i.title}`, createdAt: i.decided_at ?? i.created_at, expiresAt: null, tool: i.tool, about: "waiting", line: i.action_status === "failed" ? "It failed. Retry when the cause is fixed." : "Waiting to be written" }));
  }
  // what used to sit in Needs you and the bell: failed and stuck runs, budgets, jobs, lessons and so on (not "connect a tool", which is setup)
  // ids from where each alert opens, so a link to one still opens it after another clears
  const used = new Set<string>();
  alerting(needs(f)).forEach((n) => {
    let id = `fy_${n.source.from}_${n.href.replace(/[^A-Za-z0-9_.~:-]/g, "_").slice(0, 90)}`;
    for (let k = 2; used.has(id); k++) id = `${id.replace(/~\d+$/, "")}~${k}`;
    used.add(id);
    cards.push(card({ id, kind: "fyi", source: "fyi", ref: n.href, agentId: n.agentId ?? null, who: n.agentId ? nameOf(n.agentId) : "OPERATOR", deptId: agentDept(n.agentId ?? null), title: n.title, createdAt: new Date(f.now).toISOString(), expiresAt: null, href: n.href, line: n.sub, about: n.source.from as FyiAbout, ...(n.job ? { job: n.job } : {}), ...(n.source.from === "photos" ? { sig: photos.map((p) => `${p.date}~${p.merchant}~${p.amount_usd}`).join(",") } : {}) }));
  });
  // the Ops check's Fix-now rows (slice 2): one card per cause, replacing the failed run, stuck run and budget cards
  for (const x of ops?.findings ?? []) {
    if (x.level !== "fix") continue;
    const link = x.fix.kind === "link" ? x.fix : null;
    cards.push(card({ id: `fy_ops_${x.key.replace(/[^A-Za-z0-9_.~:-]/g, "_").slice(0, 80)}`, kind: "fyi", source: "fyi", ref: x.key, agentId: null, who: "Ops check", deptId: null, dept: "Ops check", about: "ops", title: x.title, createdAt: new Date(f.now).toISOString(), expiresAt: null, href: link ? link.href : "/activity#ops", linkLabel: link ? link.label : "Open the Ops check", line: x.why }));
  }
  // handbook edits waiting for the owner's Keep (handbook slice 4): one FYI, as the Today row was
  const hb = [...(hbRows ? waitingRows(draftsOf(hbRows)).map((w) => w.what.split(":")[0]) : []), ...Object.keys(deptDrafts).map((id) => deptName(id) ?? id)];
  const hbLine = handbookNeedLine(hb.length);
  if (hbLine) cards.push(card({ id: "fy_handbook", kind: "fyi", source: "fyi", ref: "handbook", agentId: null, who: "Handbook", deptId: null, dept: "Handbook", about: "handbook", title: hbLine, createdAt: new Date(f.now).toISOString(), expiresAt: null, href: `${HANDBOOK_HREF}#waiting`, line: `${hb.join(", ")}. Agents don’t read a draft until you keep it.` }));

  // the Monday card "What your team learned" (docs/learning.md, slice 3): one FYI while any lesson from before this Monday
  // 8 AM waits; not in the red count, since nothing waits on it. Built from the floor's waiting lessons, no extra read.
  const ln = learnedCard(f.lessonsWaiting, f.now, f.tz);
  if (ln) cards.push(card({ id: ln.id, kind: "fyi", source: "learned", ref: ln.id, agentId: null, who: "Your team", deptId: null, dept: "Lessons", title: lessonsToLook(ln.onCard.length), createdAt: new Date(ln.start).toISOString(), expiresAt: null, href: LEARNED_HREF, line: whoLine(ln.onCard.map((l) => nameOf(l.agentId))) }));

  // FYIs someone marked done stay hidden until what they say changes (the key carries a fingerprint of the words)
  const doneSet = new Set(doneRows.map((r) => r.card_key));
  const doneKeys: Record<string, string> = {};
  for (const c of cards) if (canMarkDone(c)) doneKeys[c.id] = doneKey(c);
  const shownCards = cards.filter((c) => !(c.id in doneKeys && doneSet.has(doneKeys[c.id])));

  const by = <T,>(xs: readonly T[], id: (x: T) => string) => Object.fromEntries(xs.map((x) => [id(x), x]));
  return {
    cards: shownCards, doneKeys, photos, learnedOn: ln?.onCard.length ?? 0,
    done: doneRows.slice(0, 20).map((r) => ({ key: r.card_key, title: r.title, at: r.done_at })), view, blocker, controls, chief, trust,
    approvals: by([...pendingAll, ...(view?.waiting ?? [])], (i) => i.id),
    plans: by(plans, (a) => a.id), oks: by(oks, (c) => c.id), proposals: by(pendingProps, (p) => p.id), questions: by(asked, (q) => q.id), projects,
    propCost: Object.fromEntries(pendingProps.flatMap((p) => { const c = costOf(p, bill); return c ? [[p.id, c]] : []; })),
    depts: (org?.departments ?? []).map((d) => ({ id: d.id, name: d.name })),
    decidedProps: (props ?? []).filter((p) => p.state !== "pending").slice(0, 20),
    ops: ops ? { fix: ops.findings.filter((x) => x.level === "fix").length, look: ops.findings.filter((x) => x.level === "look").length } : null,
  };
}
