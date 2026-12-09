"use client";
// Company > Departments > Edit seats (was Crew > Edit chart) (docs/org-chart.md, docs/crew-canvas.md): the structured chart for changing things.
// You on top, the company seat, then each department with its head and the seats under it. Every
// seat is a button that opens its editor in its own place on the chart ("Pages instead of drawers" slice 6): rename
// it, add seats under it, pick who sits there or remove it. A department's
// name, budget, email cap, rules and lead checks are its settings on its own page (department pages slice 7).
// The server checks every change. Looking at the crew is the chart board’s job (components/orgBoard.tsx).
import Link from "next/link";
import { useEffect, useState, useTransition } from "react";
import type { ActionResult } from "../actions";
import type { DeptView, OrgView, SeatView } from "../org";
import { Toast } from "./client";
import { Icon } from "./Icon";
import { DeptLimits, Face } from "./orgBits";
import { settingsHref } from "../dept-rules";

type Act<T extends unknown[]> = (...a: T) => Promise<ActionResult>;
export interface OrgActions {
  addDept: Act<[string]>;
  addSeat: Act<[string, string, string]>;
  editSeat: Act<[string, string, string]>;
  removeSeat: Act<[string]>;
  setHolder: Act<[string, string]>;
}

type Open = { kind: "seat"; seat: SeatView; head: boolean; company: boolean } | null;

export function OrgChart({ v, actions, notInDept }: { v: OrgView; actions: OrgActions; notInDept?: React.ReactNode }) {
  const [open, setOpen] = useState<Open>(null);
  const [toast, setToast] = useState<ActionResult | null>(null);
  const [busy, start] = useTransition();
  const [dept, setDept] = useState("");
  const run = (f: () => Promise<ActionResult>, after?: (r: ActionResult) => void) => start(async () => {
    let r: ActionResult;
    try { r = await f(); } catch (e) { r = { ok: false, text: e instanceof Error ? e.message : "Something went wrong." }; }
    setToast(r); if (r.ok) after?.(r);
  });
  const pick = (seat: SeatView, head = false, company = false) => setOpen({ kind: "seat", seat, head, company });
  const close = () => setOpen(null);
  useEffect(() => {
    if (!open) return;
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(null); };
    addEventListener("keydown", esc);
    return () => removeEventListener("keydown", esc);
  }, [open]);
  // the open seat's editor, drawn where its card was
  const editor = (s: SeatView) => (open?.seat.id === s.id ? <SeatEditor key={s.id} o={open} v={v} busy={busy} run={run} actions={actions} close={close} /> : null);

  return (
    <div className="org">
      <div className="row wrap" style={{ gap: 10, alignItems: "center" }}>
        <span className="ink2" style={{ flex: "1 1 300px", fontSize: 13, lineHeight: 1.5 }}>
          Click a seat or a department to change it. A seat gives an agent nothing by itself: what it can read or do is still its own setup.
        </span>
        <Link href="/?tab=departments&view=chart" className="btn dark sm"><Icon name="check" size={14} />Done editing</Link>
      </div>

      {v.problems.length > 0 && <div className="card" style={{ borderLeft: "4px solid var(--red)", gap: 4 }}>{v.problems.map((p) => <span key={p} style={{ fontSize: 13 }}>{p}</span>)}</div>}

      <div className="org-top">
        <div className="org-seat you"><span className="av" style={{ width: 32, height: 32, background: "var(--ink)", color: "var(--ws)", fontSize: 13, fontWeight: 700 }}>Z</span><span className="org-who"><b>You</b><span>Owner · every approval is yours</span></span></div>
        <span className="org-stem" aria-hidden="true" />
        {v.company ? editor(v.company) ?? <SeatCard s={v.company} onPick={() => pick(v.company!, false, true)} wide /> : <span className="muted" style={{ fontSize: 13 }}>No company seat yet.</span>}
        {v.departments.length > 0 && <span className="org-stem" aria-hidden="true" />}
      </div>

      <div className="org-depts">
        {v.departments.map((d) => (
          <section key={d.id} className={`card org-dept${wideDept(d) ? " wide" : ""}`} aria-label={`${d.name} department`}>
            <div className="org-dept-h">
              <span className="org-dept-n">{d.name}</span>
              <span className="muted" style={{ fontSize: 12 }}>{deptCounts(d)}</span>
              <Link href={settingsHref(d.id)} className="btn ghost xs" style={{ marginLeft: "auto" }}>Settings</Link>
            </div>
            <DeptLimits d={d} />
            {d.rules.length > 0 && (
              <details className="org-rules">
                <summary>{d.rules.length} department rule{d.rules.length === 1 ? "" : "s"}</summary>
                <ul>{d.rules.map((r) => <li key={r.id}>{r.text}</li>)}</ul>
              </details>
            )}
            <Tree s={d.head} onPick={pick} head cols={wideDept(d)} editor={editor} />
          </section>
        ))}
        <section className="card dashed org-dept" aria-label="Add a department">
          <span className="org-dept-n">New department</span>
          <span className="ink2" style={{ fontSize: 13, lineHeight: 1.5 }}>It starts with an open head seat. Add seats under the head, then build agents for them.</span>
          <div className="row" style={{ gap: 8 }}>
            <input className="input" style={{ flex: 1, minWidth: 0 }} placeholder="Customer care" maxLength={60} value={dept} onChange={(e) => setDept(e.target.value)} aria-label="Department name" />
            <button type="button" className="btn dark sm" disabled={busy || !dept.trim()} onClick={() => run(() => actions.addDept(dept), () => setDept(""))}>Add</button>
          </div>
        </section>
      </div>

      {notInDept}

      <Toast t={toast} onDone={() => setToast(null)} />
    </div>
  );
}

/** A department with leads that have their own teams spreads its leads side by side, like a printed chart. */
const wideDept = (d: DeptView) => d.head.kids.length >= 3 && d.head.kids.some((k) => k.kids.length > 0);

function Tree({ s, onPick, head, cols, editor }: { s: SeatView; onPick: (s: SeatView, head?: boolean) => void; head?: boolean; cols?: boolean; editor: (s: SeatView) => React.ReactNode }) {
  return (
    <div className="org-node">
      {editor(s) ?? <SeatCard s={s} onPick={() => onPick(s, head)} head={head} />}
      {s.kids.length > 0 && <div className={`org-kids${cols ? " cols" : ""}`}>{s.kids.map((k) => <Tree key={k.id} s={k} onPick={onPick} editor={editor} />)}</div>}
    </div>
  );
}

const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? "" : "s"}`;
const deptCounts = (d: DeptView) => `${plural(d.seats, "seat")}${d.open ? ` · ${d.open} open` : ""}`;

function SeatCard({ s, onPick, head, wide }: { s: SeatView; onPick: () => void; head?: boolean; wide?: boolean }) {
  return (
    <button type="button" className={`org-seat${s.holder === "open" ? " open" : s.holder === "owner" ? " you" : ""}${wide ? " wide" : ""}`} onClick={onPick} aria-label={`Edit seat ${s.title}`}>
      {s.agent ? <Face a={s.agent} /> : s.holder === "owner" ? <span className="av" style={{ width: 32, height: 32, background: "var(--ink)", color: "var(--ws)", fontSize: 13, fontWeight: 700 }}>Z</span> : <span className="av org-plus" style={{ width: 32, height: 32 }}><Icon name="plus" size={15} /></span>}
      <span className="org-who">
        <b>{s.agent ? s.agent.name : s.holder === "owner" ? "You" : s.title}</b>
        <span>{s.agent || s.holder === "owner" ? [s.title, s.sub].filter(Boolean).join(" · ") : s.sub || "Open seat"}</span>
        {s.agent && <span className="org-last">{s.agent.look.label} · {s.agent.last}</span>}
      </span>
      {head && <span className="tag" style={{ flex: "none" }}>HEAD</span>}
      <Icon name="pencil" size={13} style={{ flex: "none", opacity: 0.5 }} />
    </button>
  );
}

type Runner = (f: () => Promise<ActionResult>, after?: (r: ActionResult) => void) => void;

function SeatEditor({ o, v, busy, run, actions, close }: { o: Extract<Open, { kind: "seat" }>; v: OrgView; busy: boolean; run: Runner; actions: OrgActions; close: () => void }) {
  const s = o.seat;
  const [title, setTitle] = useState(s.title), [sub, setSub] = useState(s.sub);
  const [who, setWho] = useState(s.holder === "agent" && s.agent ? `agent:${s.agent.id}` : s.holder);
  const [kt, setKt] = useState(""), [ks, setKs] = useState("");
  const canRemove = !o.head && !o.company && s.holder === "open" && !s.kids.length;
  return (
    <section className="org-edit" aria-label={`Edit seat ${s.title}`}>
      <div className="org-edit-h"><b>{s.title}</b>{o.head && <span className="tag">HEAD</span>}<button type="button" className="btn ghost xs" onClick={close}>Done</button></div>
      <div className="bf-stack" style={{ gap: 14 }}>
        <div className="org-form">
          <label className="bf-field"><span className="bf-k">Seat name</span><input className="input" value={title} maxLength={60} onChange={(e) => setTitle(e.target.value)} /></label>
          <label className="bf-field"><span className="bf-k">What it covers</span><input className="input" value={sub} maxLength={120} onChange={(e) => setSub(e.target.value)} placeholder="Klaviyo flows" /></label>
          <button type="button" className="btn outline sm" disabled={busy || !title.trim() || (title === s.title && sub === s.sub)} onClick={() => run(() => actions.editSeat(s.id, title, sub))}>Save name</button>
        </div>
        <div className="org-form">
          <label className="bf-field">
            <span className="bf-k">Who sits here</span>
            <select className="input" value={who} onChange={(e) => setWho(e.target.value)}>
              <option value="open">Nobody yet (open)</option>
              <option value="owner">You (a job that stays with a person)</option>
              {v.choices.map((c) => <option key={c.id} value={`agent:${c.id}`}>{c.label}{c.seat && `agent:${c.id}` !== (s.agent ? `agent:${s.agent.id}` : "") ? ` · now in ${c.seat}` : ""}</option>)}
            </select>
            <span className="sub">An agent that sits somewhere else moves here, and its old seat opens.</span>
          </label>
          <button type="button" className="btn dark sm" disabled={busy || who === (s.holder === "agent" && s.agent ? `agent:${s.agent.id}` : s.holder)} onClick={() => run(() => actions.setHolder(s.id, who), close)}>Set</button>
        </div>
        {!o.company && (
          <div className="org-form">
            <span className="bf-k">Add a seat under it</span>
            <input className="input" value={kt} maxLength={60} onChange={(e) => setKt(e.target.value)} placeholder="Seat name, like Subscriptions" aria-label="New seat name" />
            <input className="input" value={ks} maxLength={120} onChange={(e) => setKs(e.target.value)} placeholder="What it covers (optional)" aria-label="What the new seat covers" />
            <button type="button" className="btn outline sm" disabled={busy || !kt.trim()} onClick={() => run(() => actions.addSeat(s.id, kt, ks), () => { setKt(""); setKs(""); })}>Add seat</button>
          </div>
        )}
        {canRemove && <button type="button" className="btn ghost sm" style={{ alignSelf: "flex-start", color: "var(--red-ink)" }} disabled={busy} onClick={() => run(() => actions.removeSeat(s.id), close)}><Icon name="trash-2" size={14} />Remove this seat</button>}
        {!canRemove && !o.company && <span className="sub">{o.head ? "A department keeps its head seat; remove the department instead." : s.kids.length ? "Remove the seats under it first to remove this one." : "Open the seat first to remove it."}</span>}
      </div>
    </section>
  );
}

