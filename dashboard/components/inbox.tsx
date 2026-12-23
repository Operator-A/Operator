// The Inbox (docs/inbox.md, inbox slice 1), ported from the approved mockup's desktop Inbox and phone boards: a title
// with how many wait and when the soonest goes, chips (All, Approve, Answer, FYI) and a department picker, the list on
// the left and the open card on the right. On a phone the list and the open card are each a page. Every decision is
// the source's own action (approve, reject, Allow, Cancel), so
// deciding here is the same tap as anywhere else. History and levels sits folded under the list.
import Link from "next/link";
import { TeammateOffer } from "@/dashboard/components/teamClient";
import { AnswerStep, AskBox, CheckStep, ComparePick } from "@/dashboard/components/jobsClient";
import type { Floor, ReactRules } from "@/dashboard/data";
import type { InboxData } from "@/dashboard/inbox";
import { FYI_LINK, KIND_WORD, avInitial, avTint, batchOf, canFold, counts, headWhen, headline, inboxHref, whenLine, type InboxCard, type InboxRow, type InboxShow } from "@/dashboard/inbox-rules";
import { Change, KIND_LABEL, LeadBits, Tag } from "@/dashboard/components/approvalBits";
import { BROWSER_SUBMIT } from "@/core/browser-form-rules";
import { ActionButton } from "@/dashboard/components/client";
import { RejectButton } from "@/dashboard/components/react";
import { CardEdit } from "@/dashboard/components/cardEdit";
import { cardFields } from "@/core/edit-rules";
import { cardExtras } from "@/core/revise-rules";
import { DeptPick } from "@/dashboard/components/inboxPick";
import { InboxDecided, InboxPanes, InboxSwitch, OtherLike, type PaneMeta } from "@/dashboard/components/inboxSwitch";
import { approve, approveLike, reject, acceptPromotion, declinePromotion, cancelAction, applyWaiting, retryAction, trustToDraft, keepLessonAt, discardLessonLine, forgetMemoryLine } from "@/dashboard/actions";
import { answerAsked } from "@/dashboard/questionActions";
import { markDone, undoDone } from "@/dashboard/inboxActions";
import { usd } from "@/core/cost-rules";
import { AnswerCard } from "@/dashboard/components/answerCard";
import { when } from "@/dashboard/format";
import { Learned } from "@/dashboard/components/learned";
import type { LearnedData } from "@/dashboard/learned";

const tint = avTint, ini = avInitial;
const NO_RULES = { deptName: null, agent: [], department: [], crew: [] };
const CHECK = <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5" /></svg>;
const BACK = <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" aria-hidden="true"><path d="M15 18l-6-6 6-6" /></svg>;

export const kindLabel = (tool: string) => KIND_LABEL[tool] ?? "Mercury change";

/** How many rows' cards the page draws up front, so opening one needs no trip to the server (inboxSwitch.tsx). */
export const PANES_MAX = 40;

/** The rows whose cards are drawn up front: the first PANES_MAX shown (not the Monday card, which is a page of its own), and the open one. */
export function paneRows(shown: readonly InboxRow[], open: InboxRow | null): InboxRow[] {
  const rows = shown.filter((r) => r.card.source !== "learned").slice(0, PANES_MAX);
  return open && open.card.source !== "learned" && !rows.some((r) => r.id === open.id) ? [...rows, open] : rows;
}

export interface InboxViewProps {
  f: Floor; d: InboxData; rows: InboxRow[]; shown: InboxRow[]; open: InboxRow | null; picked: boolean;
  /** The card asked for was decided or expired since. */
  gone: boolean;
  show: InboxShow; dept: string | null; approver: boolean; owner: boolean;
  /** Each drawn card's agent's rules, for Reject. */
  rules: Record<string, ReactRules>;
  /** The Monday card, read only when the Learned chip is picked (docs/learning.md, slice 3). */
  learned?: LearnedData | null;
}

export function InboxView({ f, d, rows, shown, open, picked, gone, show, dept, approver, owner, rules, learned }: InboxViewProps) {
  const now = f.now;
  const c = counts(rows);
  const chips: [InboxShow, string, number][] = [["all", "All", c.all], ["approve", "Approve", c.approve], ...(c.answer ? [["answer", "Answer", c.answer] as [InboxShow, string, number]] : []), ["fyi", "FYI", c.fyi],
    // the Monday card's own chip, while it has lessons on it (or while it is the one shown)
    ...(d.learnedOn || show === "learned" ? [["learned", "Learned", d.learnedOn] as [InboxShow, string, number]] : [])];
  const deptHrefs = Object.fromEntries([["", inboxHref({ show })], ...d.depts.map((x) => [x.id, inboxHref({ show, dept: x.id })])]);
  // every drawn card, so a tap on a row opens it at once and deciding one moves to the next (inboxSwitch.tsx)
  const drawn = show === "learned" ? [] : paneRows(shown, open);
  const order = drawn.map((r) => r.id);
  const hrefs = Object.fromEntries(drawn.map((r) => [r.id, inboxHref({ open: r.id, show, dept })]));
  // what the frame needs of each drawn card: its approval, its run of alike cards (the "n of N" bar), its title
  const meta: Record<string, PaneMeta> = Object.fromEntries(drawn.map((r): [string, PaneMeta] => {
    const c = r.card, ap = !r.members && c.source === "approval" ? d.approvals[c.ref] : undefined;
    return [r.id, { ref: ap ? ap.id : null, batch: ap ? batchOf(c) : null, tool: c.tool ?? null, title: c.title, fold: !!ap && canFold(c.tool) }];
  }));
  const panes = Object.fromEntries(drawn.map((r) => [r.id, <Detail key={r.id} r={r} f={f} d={d} now={now} approver={approver} owner={owner} rules={rules} show={show} dept={dept} />]));
  const clear = <div className="ibx-clear">{shown.length || !rows.length ? "All clear. New cards land here." : "Nothing here. Pick another chip."}</div>;
  const other = open && !order.includes(open.id) ? <Detail r={open} f={f} d={d} now={now} approver={approver} owner={owner} rules={rules} show={show} dept={dept} />
    : gone ? <div className="ibx-clear"><span>This card was decided or expired.{shown[0] && <> <Link href={inboxHref({ open: shown[0].id, show, dept })}>Open the next one ›</Link></>}</span></div>
    : clear;
  return (
    <InboxSwitch className="dp ibx" order={order} hrefs={hrefs} base={inboxHref({ show, dept })} fallback={!picked && open ? open.id : null} meta={meta}
      writesOff={!!d.blocker} retryAct={approver ? retryAction : null} likeAct={approver ? approveLike : null}>
      <div className="ibx-head">
        <h1>Inbox</h1>
        <span className="ibx-hl">{headline(rows, now)}</span>
        <span className="ibx-sp" />
        <nav className="ibx-chips" aria-label="Show">
          {chips.map(([k, label, n]) => <Link key={k} href={inboxHref({ show: k, dept })} className={show === k ? "on" : undefined} aria-current={show === k ? "true" : undefined}>{label} <span>{n}</span></Link>)}
        </nav>
        {d.depts.length > 0 && <DeptPick value={dept ?? ""} options={d.depts} hrefs={deptHrefs} />}
      </div>
      {d.blocker && c.approve > 0 && <div className="ibx-warn">Approving records your decision. Nothing is written yet: {d.blocker}. Approved items stay approved and go out once that’s fixed.</div>}
      {show === "learned" ? (
        learned ? <Learned d={learned} tz={f.tz} owner={owner} keep={approver ? keepLessonAt : null} discard={approver ? discardLessonLine : null} forget={approver ? forgetMemoryLine : null} />
          : <div className="ibx-clear">The lessons card can’t be read right now.</div>
      ) : <div className="ibx-grid">
        <section className="ibx-list" aria-label="Cards">
          <InboxDecided className="ibx-decided dk" />
          {shown.map((r) => <Row key={r.id} r={r} on={open?.id === r.id} now={now} show={show} dept={dept} />)}
          {!shown.length && <div className="ibx-empty">Nothing waits for you here.</div>}
          <History f={f} d={d} approver={approver} />
        </section>
        <section className="ibx-open" aria-label="Open card">
          <Link href={inboxHref({ show, dept })} className="ibx-back" data-back="">{BACK}Inbox</Link>
          <InboxPanes panes={panes} order={order} empty={clear} other={other} />
        </section>
      </div>}
    </InboxSwitch>
  );
}

function Av({ c, big }: { c: InboxCard; big?: boolean }) {
  return <span className={`ibx-av t${tint(c.who)}${big ? " big" : ""}`} aria-hidden="true">{ini(c.who)}</span>;
}
const Chip = ({ k, big }: { k: InboxCard["kind"]; big?: boolean }) => <span className={`ibx-chip ${k}${big ? " big" : ""}`}>{KIND_WORD[k]}</span>;

function Row({ r, on, now, show, dept }: { r: InboxRow; on: boolean; now: number; show: InboxShow; dept: string | null }) {
  const c = r.card;
  return (
    <Link href={c.source === "learned" ? inboxHref({ show: "learned" }) : inboxHref({ open: r.id, show, dept })} className={"ibx-row" + (on ? " on" : "")} aria-current={on ? "true" : undefined} scroll={false} data-row={c.source === "learned" ? undefined : r.id}>
      <Av c={c} />
      <span className="ibx-rt">
        <span className="ibx-rk"><Chip k={c.kind} /><span>{c.who} · {c.dept}</span></span>
        <b>{r.members ? `${c.title} · Approve all like this` : c.title}</b>
        <span className={"ibx-when" + (c.kind === "answer" ? " blue" : "")}>{whenLine(c, now, !!r.members)}</span>
      </span>
    </Link>
  );
}

/** Rows in the mockup's grey box: label on the left, value on the right. */
const Rows = ({ rows }: { rows: [string, React.ReactNode][] }) => (
  <div className="ibx-rows">{rows.map(([k, v]) => <div key={k}><span>{k}</span><span>{v}</span></div>)}</div>
);

function Detail({ r, f, d, now, approver, owner, rules, show, dept }: { r: InboxRow; f: Floor; d: InboxData; now: number; approver: boolean; owner: boolean; rules: Record<string, ReactRules>; show: InboxShow; dept: string | null }) {
  const c = r.card;
  let body: React.ReactNode = null, note: React.ReactNode = null, buttons: React.ReactNode = null;
  let lead: React.ReactNode = <span className="ibx-sp" />, line: React.ReactNode = null;
  let editable: { id: string; agentId: string; edit: ReturnType<typeof cardFields>; extras: ReturnType<typeof cardExtras> } | null = null; // approval cards slice 1: Edit beside Reject
  if (r.members) {
    const items = r.members.map((m) => d.approvals[m.ref]).filter(Boolean);
    const n = r.members.length;
    body = <Rows rows={r.members.map((m) => [m.title, whenLine(m, now)])} />;
    note = `Alike: same agent, same kind of action (${kindLabel(c.tool ?? "")}). Approving all is the same as approving each one alone.`;
    buttons = <>
      <Link href={inboxHref({ open: r.members[0].id, show, dept })} className="ibx-btn">Open one by one</Link>
      {approver && <ActionButton className="ibx-btn dark" dim busyLabel="Approving…" action={approveLike.bind(null, items.map((i) => i.id))}
        confirm={{ title: `Approve all ${n}?`, body: `${items.map((i) => i.title).join(", ")}. Each is checked again right before it is written, exactly as when you approve it alone.${d.blocker ? ` Nothing is written until this is fixed: ${d.blocker}.` : ""}`, lines: [{ k: "Cards", v: String(n) }, { k: "Kind", v: kindLabel(c.tool ?? "") }], confirmLabel: `Approve all ${n}`, kind: "dark" }}>Approve all {n}</ActionButton>}
    </>;
  } else if (c.source === "approval" || c.source === "waiting") {
    const i = d.approvals[c.ref];
    if (!i) return <div className="ibx-clear">This card was decided or expired.</div>;
    body = <Change i={i} />;
    note = <>{i.reasoning && <span>{i.reasoning}</span>}{d.view && <LeadBits i={i} view={d.view} tz={f.tz} />}{i.brain_note && <span>{i.brain_note}</span>}</>;
    if (c.source === "waiting") buttons = <>
      <Tag s={i.action_status} />
      {i.action_status === "failed"
        ? <ActionButton className="ibx-btn dark" disabled={!d.controls || !approver} action={retryAction.bind(null, i.action_id)}>Retry</ActionButton>
        : <ActionButton className="ibx-btn dark" disabled={!d.controls || !approver} title={!d.controls ? "Real runs are off on this OPERATOR" : undefined} action={applyWaiting}
          confirm={{ title: "Apply approved changes?", body: "Each one is checked again first. Each runs as its agent, so it’s skipped while that agent is off duty.", confirmLabel: "Apply now" }}>Apply now</ActionButton>}
    </>;
    else if (approver) {
      const e = cardFields(i.tool, i.preview as Record<string, unknown>), x = cardExtras(i.tool, i.preview as Record<string, unknown>);
      if (e || x.rev) editable = { id: i.id, agentId: i.agent_id, edit: e, extras: x };
      // one by one (docs/inbox.md): the rest of a run of alike cards in one tap, and Skip on a phone
      lead = <OtherLike id={r.id} tool={kindLabel(c.tool ?? "")} where="bar" />;
      line = <OtherLike id={r.id} tool={kindLabel(c.tool ?? "")} where="line" />;
      buttons = <>
      <RejectButton reject={reject.bind(null, i.id)} agentName={c.who} rules={rules[i.agent_id] ?? NO_RULES} label={<>Reject<kbd className="ibx-kbd" data-k="r">R</kbd></>} className="ibx-btn" />
      <ActionButton className="ibx-btn dark" dim="approve" busyLabel="Approving…" action={approve.bind(null, i.id)}>{i.tool === BROWSER_SUBMIT ? "Approve and send" : "Approve"}<kbd className="ibx-kbd" data-k="a">A</kbd></ActionButton>
    </>;
    }
  } else if (c.source === "offer") {
    const o = d.trust.offers.find((x) => `${x.agentId}~${x.tool}` === c.ref);
    if (!o) return <div className="ibx-clear">This suggestion was answered.</div>;
    body = <p className="ibx-body">{o.text}</p>;
    note = "Caps, refusals and fresh checks still apply to every one. You can switch it back to Ask me any time.";
    if (owner) buttons = <>
      <ActionButton className="ibx-btn" action={declinePromotion.bind(null, o.agentId, o.tool)}>Not yet</ActionButton>
      <ActionButton className="ibx-btn dark" action={acceptPromotion.bind(null, o.agentId, o.tool)}>Yes, switch to Allow</ActionButton>
    </>;
  } else if (c.source === "scheduled") {
    const a = d.trust.scheduled.find((x) => x.id === c.ref);
    if (!a) return <div className="ibx-clear">This already went out or was cancelled.</div>;
    body = <Rows rows={[["Action", `${a.what}: ${a.label}`], ["Goes out", `after ${when(a.executeAfter, f.tz)} (undo window)`]]} />;
    note = `You set this kind of action to Allow for ${a.name}. Cancel writes nothing.`;
    if (approver) buttons = <>
      <ActionButton className="ibx-btn" action={cancelAction.bind(null, a.id, "wrong")} title="Cancels it. Nothing is written.">Cancel, it’s wrong</ActionButton>
      <ActionButton className="ibx-btn dark" action={cancelAction.bind(null, a.id, "not_now")}>Cancel it</ActionButton>
    </>;
  } else if (c.source === "learned") {
    // the Monday card (docs/learning.md, slice 3) is a page of its own under the Learned chip
    body = c.line ? <p className="ibx-body">{c.line}</p> : null;
    note = "Each lesson rests on what happened to its agent’s work. Keep puts it where you pick; nothing loads until you do.";
    buttons = <Link href={inboxHref({ show: "learned" })} className="ibx-btn dark">Look at the lessons</Link>;
  } else {
    body = c.about === "photos" && d.photos.length
      ? <Rows rows={[...d.photos.slice(0, 8).map((p): [string, string] => [`${p.merchant} · ${p.date}`, usd(p.amount_usd)]), ...((f.photosWaiting ?? 0) > 8 ? [["More", `and ${(f.photosWaiting ?? 0) - 8} more`] as [string, string]] : [])]} />
      : c.line ? <p className="ibx-body">{c.line}</p> : null;
    if (c.about === "photos") note = "Forward each receipt to the business’s Gmail and the bookkeeper finds it on its next run. With no receipt, mark this done: after a while the bank record stands in for it.";
    buttons = c.href ? <Link href={c.href} className={"ibx-btn" + (d.doneKeys[c.id] && approver ? "" : " dark")}>{c.linkLabel ?? (c.about ? FYI_LINK[c.about] : "Open")}</Link> : null;
  }
  // Done hides an FYI for everyone until what it says changes (decided 2026-12-09); Approve and Answer cards leave by being decided
  const doneK = approver ? d.doneKeys[c.id] : undefined;
  if (doneK) buttons = <>{buttons}<ActionButton className="ibx-btn dark" dim busyLabel="Marking…" action={markDone.bind(null, doneK, c.title)}>{CHECK}Done</ActionButton></>;
  const head = (
    <div className="ibx-dh">
      <Av c={c} big />
      <span className="ibx-dt"><span className="ibx-rk"><Chip k={c.kind} big /><span>{c.who} · {c.dept}</span></span><h2>{r.members ? `${c.title} · Approve all like this` : c.title}</h2></span>
      {headWhen(c, now, !!r.members) && <span className={"ibx-when" + (c.kind === "answer" ? " blue" : "")}>{headWhen(c, now, !!r.members)}</span>}
    </div>
  );
  // an Answer card (inbox slice 2) draws its options and Send answer itself, so the pick and the button share one state
  // a job step waiting on you (jobs slice 3): answered here exactly as on the job page, through the same action
  if (c.source === "step") {
    const st = d.steps[c.ref];
    if (!st) return <div className="ibx-clear">This step was answered or its run stopped.</div>;
    const open = <Link href={c.href ?? "/jobs"} className="ibx-btn soft">Open the job</Link>;
    if (!approver) return <>{head}<p className="ibx-body">Waiting on an approver.</p><div className="ibx-foot">{open}</div></>;
    if (st.kind === "ask" && st.question) return <>{head}<p className="ibx-body">{st.job} · step {st.n}, {st.question.step}</p>
      <AskBox key={c.id} jobId={st.jobId} stepId={st.stepId} n={st.n} question={st.question.question} options={st.question.options} why={st.question.why} from={st.question.from} owner={owner} where={{ step: st.question.step, job: st.job, dept: st.question.dept, jobs: null }} />
      <div className="ibx-foot"><span className="ibx-sp" />{open}</div></>;
    return <>{head}{st.kind === "compare"
      ? <ComparePick key={c.id} jobId={st.jobId} stepId={st.stepId} drafts={st.drafts.map((x) => ({ side: x.side, label: x.label ?? x.model, text: x.text }))} score={null} note={st.note} />
      : st.kind === "check"
      ? <CheckStep key={c.id} jobId={st.jobId} stepId={st.stepId} output={st.output ?? ""} note={st.note} owner={owner} />
      : <AnswerStep key={c.id} jobId={st.jobId} stepId={st.stepId} ask={st.ask ?? "done"} options={st.options} from={st.from ? st.from.replace(". ", ", ") : null} unit={st.unit} title={st.title} pictures={st.pictures ?? []} />}
      <div className="ibx-foot"><span className="ibx-sp" />{open}</div></>;
  }
  if (c.source === "teammate") {
    const o = d.teammates[c.ref];
    if (!o) return <div className="ibx-clear">This was answered.</div>;
    return <>{head}<p className="ibx-body">In {o.job} · {o.model}{o.reads.length ? ` · reads ${o.reads.join(", ")}` : ""}</p>
      {owner ? <TeammateOffer key={c.id} doer={o.doer} suggest={o.suggest} /> : <p className="ibx-body">The owner names it.</p>}
      <div className="ibx-foot"><span className="ibx-sp" /><Link href={c.href ?? "/jobs"} className="ibx-btn soft">Open the job</Link></div></>;
  }
  if (c.source === "question") {
    const q = d.questions[c.ref];
    if (!q) return <div className="ibx-clear">This question was answered or expired.</div>;
    return <>{head}<AnswerCard key={c.id} why={q.why} options={q.options} dflt={q.default_choice} who={c.who} send={approver ? answerAsked.bind(null, q.id) : null} /></>;
  }
  if (editable) return (
    <>
      {head}
      <CardEdit key={c.id} kit="inbox" id={editable.id} agentName={c.who} owner={owner} deptName={(rules[editable.agentId] ?? NO_RULES).deptName} edit={editable.edit} {...editable.extras}
        draft={<div className="ibx-dbody">{body}</div>} middle={<>{note && <span className="ibx-note">{note}</span>}<span className="ibx-sp" /></>}
        lead={lead} tail={buttons} />
      {line}
    </>
  );
  return (
    <>
      {head}
      <div className="ibx-dbody">{body}</div>
      {note && <span className="ibx-note">{note}</span>}
      {line}
      <span className="ibx-sp" />
      <div className="ibx-foot">
        {lead}
        {buttons}
      </div>
    </>
  );
}

/** History and levels, folded at the foot of the list (was at the foot of Company › Approvals): trust levels, what was decided, the gateway log. */
function History({ f, d, approver }: { f: Floor; d: InboxData; approver: boolean }) {
  const view = d.view, trust = d.trust;
  return (
    <details className="ibx-hist" id="history">
      <summary>History and levels ›</summary>
      {d.done.length > 0 && <>
        <h5>Marked done</h5>
        <div className="co-rows">
          {d.done.map((x) => (
            <div key={x.key} className="co-row"><span>{x.title}</span><small>{when(x.at, f.tz)}</small>
              {approver && <ActionButton className="dp-btn sm" action={undoDone.bind(null, x.key)}>Undo</ActionButton>}
            </div>
          ))}
        </div>
      </>}
      <h5>Trust levels</h5>
      <span className="dp-note">Earned per agent and kind of action: 28 of the last 30 approved unedited, then you confirm.</span>
      {trust.problem && <span className="dp-note">{trust.problem}</span>}
      <div className="co-rows">
        {!trust.lines.length && <span className="dp-note">No kinds of action yet.</span>}
        {trust.lines.map((l) => (
          <div key={`${l.agentId}:${l.tool}`} className="co-row"><span><b>{l.name} · {l.what}</b> <small>· {l.levelWords}</small><br /><small>{l.words}{l.reason && l.level === "draft" && l.changedAt ? ` Last change: ${l.reason}` : ""}</small></span>
            {approver && l.level !== "draft" && <ActionButton className="dp-btn sm" action={trustToDraft.bind(null, l.agentId, l.tool)}>Back to Ask me</ActionButton>}
          </div>
        ))}
      </div>
      <h5>Decided</h5>
      <div className="co-rows">
        {!view?.decided.length && <span className="dp-note">Nothing decided yet.</span>}
        {view?.decided.map((i) => (
          <div key={i.id} className="co-row"><span>{i.title}{i.action_reason && <small> · {i.action_reason}</small>}</span><small>{i.decided_at ? when(i.decided_at, f.tz) : ""}</small><Tag s={i.status === "expired" ? "expired" : i.action_status} /></div>
        ))}
      </div>
      <h5>Gateway log</h5>
      <span className="dp-note">Every write an agent asked for, allowed or refused.</span>
      <div className="co-rows">
        {!view?.log.length && <span className="dp-note">No actions yet.</span>}
        {view?.log.map((g) => (
          <div key={g.id} className="co-row"><span><b>{f.byId[g.agent_id]?.name ?? g.agent_id}</b> · <code>{g.tool}</code> · {g.action_type}{g.reason && <small> · {g.reason}</small>}</span><small>{when(g.created_at, f.tz)}</small><Tag s={g.status} />
            {g.exec_run_id && <Link href={`/runs/${g.exec_run_id}`} className="dp-note">run</Link>}
          </div>
        ))}
      </div>
      <Link href="/connections/find#requests" className="dp-note co-link">Tools you asked for, and how many times, are on Find a tool ›</Link>
    </details>
  );
}
