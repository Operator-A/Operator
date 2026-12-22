// The Inbox's one read round (docs/inbox.md, inbox slice 1): every approval card,
// trust offer, action going out on Allow, approved change not applied yet and FYI, as InboxCards
// (dashboard/inbox-rules.ts), with the rows behind them so each detail can draw its own card. Read in one parallel
// round; nothing here decides anything.
import { teamView, type TeamOffer } from "@/core/teammates";
import { readOpsLight } from "@/core/ops";
import { getApprovals, type ApprovalItem, type ApprovalsView, type Floor } from "./data";
import { trustView, type TrustView } from "./trust";
import { writeBlocker } from "@/core/gateway";
import { controlsOn } from "./session";
import { alerting, needs } from "./needs";
import { deptOf } from "@/core/org-rules";
import { loadDeptDrafts, loadHandbookRows } from "@/core/handbook";
import { HANDBOOK_HREF, draftsOf, handbookNeedLine, waitingRows } from "@/core/handbook-rules";
import { DONE_DAYS, inFlight, approvalExpiry, canMarkDone, doneKey, type FyiAbout, type InboxCard } from "./inbox-rules";
import { db } from "@/core/db";
import { yourSteps, type YourStep } from "@/core/jobmaps";
import { allOpenQuestions } from "@/core/questions";
import type { QuestionRow } from "@/core/question-rules";
import { when } from "./format";
import { LEARNED_HREF, learnedCard, lessonsToLook, whoLine } from "@/core/learning-rules";

export interface InboxData {
  cards: InboxCard[];
  view: ApprovalsView | null;
  approvals: Record<string, ApprovalItem>;
  /** Questions agents asked (inbox slice 2), by id. */
  questions: Record<string, QuestionRow>;
  /** Job steps waiting on you (jobs slice 3), by step id. */
  steps: Record<string, YourStep>;
  /** Steps ready to become teammates (jobs slice 3b), by doer id. */
  teammates: Record<string, TeamOffer>;
  trust: TrustView;
  /** Why approving records a decision but writes nothing yet (real runs off, a sign-in missing), or null. */
  blocker: string | null;
  controls: boolean;
  /** Departments on the chart, for the picker. */
  depts: { id: string; name: string }[];
  /** The Ops check's counts, for Today's line; null when it can't be read. */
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
  const [view, trust, blocker, hbRows, deptDrafts, asked, doneRows, photos, ops, mine, team] = await Promise.all([
    getApprovals(full).catch(() => null),
    full ? trustView().catch(NO_TRUST) : Promise.resolve(NO_TRUST(null)),
    !full ? Promise.resolve(null) : !controls ? Promise.resolve("Real runs are off on this OPERATOR") : writeBlocker().catch(() => null),
    loadHandbookRows().catch(() => null),
    loadDeptDrafts().catch(() => ({} as Awaited<ReturnType<typeof loadDeptDrafts>>)),
    allOpenQuestions().catch(() => [] as QuestionRow[]),
    // FYIs marked done (decided 2026-12-09); none until that migration is applied. The Ops check's Not now rows (`ops:`) stay out
    db().from("inbox_done").select("card_key, title, done_at").not("card_key", "like", "ops:%").gt("done_at", new Date(f.now - DONE_DAYS * 864e5).toISOString()).order("done_at", { ascending: false }).limit(300)
      .then((x) => (x.error ? [] : (x.data ?? []) as { card_key: string; title: string; done_at: string }[]), () => []),
    // read for the Today strip too, so a receipt FYI marked done has the same key on both
    f.photosWaiting ? db().from("expense_docs").select("date, merchant, amount_usd").eq("status", "needs_photo").order("date", { ascending: false }).limit(20)
      .then((x) => (x.data ?? []).map((d) => ({ date: String(d.date), merchant: String(d.merchant), amount_usd: Number(d.amount_usd) })), () => []) : Promise.resolve([]),
    // the Ops check (docs/ops.md, slice 2): one FYI per Fix-now row, from the light read (no spend or goals); Today's
    // strip shows its own Ops check line instead, in its own frame
    full ? readOpsLight().catch(() => null) : null,
    // job steps waiting on you (jobs slice 3): your own steps and writing steps you check first
    yourSteps().catch(() => [] as YourStep[]),
    // steps ready to become teammates (jobs slice 3b): an FYI for the owner, never red
    full ? teamView().catch(() => null) : Promise.resolve(null),
  ]);
  const mateOffers = team && !("missing" in team) ? team.offers : [];
  const pendingAll = view ? [...view.pending, ...view.withLead] : [];
  const deptName = (id: string | null | undefined) => (id ? org?.departments.find((d) => d.id === id)?.name ?? null : null);
  const agentDept = (aid: string | null) => (aid && org ? deptOf(org, aid)?.id ?? null : null);
  const nameOf = (aid: string | null) => (aid ? f.byId[aid]?.name ?? view?.names[aid] ?? aid : "OPERATOR");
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
  // questions agents asked (inbox slice 2): Answer cards, red until answered or they take their default
  for (const q of asked) {
    cards.push(card({ id: `qu_${q.id}`, kind: "answer", source: "question", ref: q.id, agentId: q.agent_id, who: nameOf(q.agent_id), deptId: agentDept(q.agent_id), title: q.question, createdAt: q.created_at, expiresAt: Date.parse(q.expires_at), takes: q.options[q.default_choice] }));
  }
  for (const st of mine) {
    cards.push(card({ id: `js_${st.stepId}`, kind: "answer", source: "step", ref: st.stepId, agentId: null, who: st.job, deptId: null, dept: "Jobs", title: st.kind === "ask" && st.question ? st.question.question : st.kind === "check" ? `Check: ${st.title}` : st.kind === "compare" ? `Pick the better one: ${st.title}` : st.title, createdAt: st.at, expiresAt: null, href: `/jobs/${st.jobId}?run=${st.runId}#rf-s${st.n}`, line: `${st.practice ? "Practice run · " : ""}${st.job} · step ${st.n} of ${st.of}` }));
  }
  for (const o of mateOffers) {
    cards.push(card({ id: `tm_${o.doer}`, kind: "fyi", source: "teammate", ref: o.doer, agentId: null, who: o.job, deptId: null, dept: "Jobs", title: `“${o.step}” came back clean ${o.streak} runs in a row. Make it a teammate?`, createdAt: new Date(f.now).toISOString(), expiresAt: null, href: `/jobs/${o.jobId}`, about: "teammate", line: "It keeps its record and lessons, and you can put it on a step in other jobs" }));
  }
  for (const o of trust.offers) {
    cards.push(card({ id: `of_${o.agentId}~${o.tool}`, kind: "fyi", source: "offer", ref: `${o.agentId}~${o.tool}`, agentId: o.agentId, who: nameOf(o.agentId), deptId: agentDept(o.agentId), title: "OPERATOR suggests Allow", createdAt: new Date(f.now).toISOString(), expiresAt: null, tool: o.tool, about: "offer", line: "28 of the last 30 went through unedited" }));
  }
  for (const a of trust.scheduled) {
    cards.push(card({ id: `sc_${a.id}`, kind: "fyi", source: "scheduled", ref: a.id, agentId: a.agentId, who: a.name, deptId: agentDept(a.agentId), title: `${a.label}: going out on Allow`, createdAt: new Date(f.now).toISOString(), expiresAt: null, about: "scheduled", line: `Goes out after ${when(a.executeAfter, f.tz)} · undo window` }));
  }
  for (const i of view?.waiting ?? []) {
    // just approved and still being written (the write runs after the tap's response): not news yet; a failure shows at once
    if (inFlight(i.action_status, i.decided_at, f.now)) continue;
    cards.push(card({ id: `wt_${i.id}`, kind: "fyi", source: "waiting", ref: i.id, agentId: i.agent_id, who: nameOf(i.agent_id), deptId: i.department_id, title: `Approved, not applied yet: ${i.title}`, createdAt: i.decided_at ?? i.created_at, expiresAt: null, tool: i.tool, about: "waiting", line: i.action_status === "failed" ? "It failed. Retry when the cause is fixed." : "Waiting to be written" }));
  }
  // what used to sit in Needs you and the bell: failed and stuck runs, budgets, lessons and so on (not "connect a tool", which is setup)
  // ids from where each alert opens, so a link to one still opens it after another clears
  const used = new Set<string>();
  alerting(needs(f)).forEach((n) => {
    let id = `fy_${n.source.from}_${n.href.replace(/[^A-Za-z0-9_.~:-]/g, "_").slice(0, 90)}`;
    for (let k = 2; used.has(id); k++) id = `${id.replace(/~\d+$/, "")}~${k}`;
    used.add(id);
    cards.push(card({ id, kind: "fyi", source: "fyi", ref: n.href, agentId: n.agentId ?? null, who: n.agentId ? nameOf(n.agentId) : "OPERATOR", deptId: agentDept(n.agentId ?? null), title: n.title, createdAt: new Date(f.now).toISOString(), expiresAt: null, href: n.href, line: n.sub, about: n.source.from as FyiAbout, ...(n.source.from === "photos" ? { sig: photos.map((p) => `${p.date}~${p.merchant}~${p.amount_usd}`).join(",") } : {}) }));
  });
  // the Ops check's Fix-now rows (slice 2): one card per cause, replacing the failed run, stuck run and budget cards
  for (const x of ops?.findings ?? []) {
    if (x.level !== "fix") continue;
    const link = x.fix.kind === "link" ? x.fix : null;
    cards.push(card({ id: `fy_ops_${x.key.replace(/[^A-Za-z0-9_.~:-]/g, "_").slice(0, 80)}`, kind: "fyi", source: "fyi", ref: x.key, agentId: null, who: "Ops check", deptId: null, dept: "Ops check", about: "ops", title: x.title, createdAt: new Date(f.now).toISOString(), expiresAt: null, href: link ? link.href : "/activity#ops", linkLabel: link ? link.label : "Open the Ops check", line: x.why, sig: x.sig }));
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
    done: doneRows.slice(0, 20).map((r) => ({ key: r.card_key, title: r.title, at: r.done_at })), view, blocker, controls, trust,
    approvals: by([...pendingAll, ...(view?.waiting ?? [])], (i) => i.id),
    questions: by(asked, (q) => q.id),
    steps: by(mine, (x) => x.stepId),
    teammates: by(mateOffers, (o) => o.doer),
    depts: (org?.departments ?? []).map((d) => ({ id: d.id, name: d.name })),
  };
}
