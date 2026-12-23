"use client";
// Edit on an approval card (approval cards slice 1, docs/trust.md, decided 2026-12-11): the card's draft and its buttons,
// with Edit beside Approve and Not this. Edit swaps the draft for boxes holding only the words the kind lets a person
// change (core/edit-rules.ts); "Approve with my edits" sends only the fields that changed, with optional Teach words.
// Follows the approved mockup: pill buttons on a computer; on a phone a row of icon chips over a full-width Approve.
// Talk to <agent> (slice 3) opens a short thread with the agent under the card (full screen on a phone); it loads only
// when opened, and Revise with this sends the card back with the approver's own lines.
import { useEffect, useRef, useState, useTransition } from "react";
import { createPortal } from "react-dom";
import { approveEdited, openCardTalk, reviseWithTalk, sendBackCard, settleCardLesson, talkOnCard, type TalkView } from "@/dashboard/editActions";
import { dimCard, Toast } from "@/dashboard/components/client";
import type { CardField } from "@/core/edit-rules";
import type { CardRevision } from "@/core/revise-rules";
import type { ActionResult } from "@/dashboard/actions";
import { Select } from "@/dashboard/components/select";
import { useSwipeDown } from "@/dashboard/components/sheetTouch";

export const PencilIcon = () => <svg className="ce-ic" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M4 20h4L19 9l-4-4L4 16z" /></svg>;
export const BackIcon = () => <svg className="ce-ic" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M9 14L4 9l5-5" /><path d="M4 9h10a6 6 0 0 1 0 12h-3" /></svg>;
export const TalkIcon = () => <svg className="ce-ic" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M5 18l-1 3 4-2a8 8 0 1 0-3-1z" /></svg>;
const LockIcon = () => <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" aria-hidden="true"><rect x="5" y="11" width="14" height="9" rx="2" /><path d="M8 11V8a4 4 0 0 1 8 0v3" /></svg>;

const TEACH_MAX = 280;
const NOTE_MAX = 500;
const NOTE_CHIPS = ["Shorter", "Warmer", "Lead with the offer", "Sound like our brand book"];

/** Revision n of 3, the approver's note and What changed (approval cards slice 2), worked out on the server. */
function RevisionBits({ rev }: { rev: CardRevision }) {
  const [show, setShow] = useState(true);
  if (rev.n < 2) return null;
  return (
    <div className="ce-rev">
      <span className="ce-rev-h"><span className="ce-pill">Revision {rev.n} of {rev.of}</span>{rev.note && <span>You sent it back: “{rev.note}”</span>}
        {rev.changed.length > 0 && <button type="button" className="ce-mini" aria-pressed={show} onClick={() => setShow(!show)}>{show ? "Hide what changed" : "What changed"}</button>}</span>
      {show && rev.changed.map((c) => (
        <div key={c.label} className="ce-diff"><span className="ce-diff-k">{c.label}</span>
          <p>{c.segs.map((g, i) => <span key={i} className={g.op === "add" ? "ce-add" : g.op === "del" ? "ce-del" : undefined}>{g.t}</span>)}</p></div>
      ))}
    </div>
  );
}

/** The lesson the agent drew from the approver's note, waiting on the card for Keep or Not quite. */
function CardLesson({ id, agentName, lesson }: { id: string; agentName: string; lesson: { id: string; text: string } }) {
  const [done, setDone] = useState<string | null>(null);
  const [busy, start] = useTransition();
  const go = (keep: boolean) => start(async () => {
    let r: ActionResult;
    try { r = await settleCardLesson(id, lesson.id, keep); } catch (e) { r = { ok: false, text: e instanceof Error ? e.message : "Something went wrong." }; }
    setDone(r.ok ? (keep ? `Kept. ${agentName} follows it from its next run. Change it on ${agentName}’s Desk.` : `Not kept. ${agentName} won’t use it.`) : r.text);
  });
  return (
    <section className="ce-learned">
      <span className="ce-learned-k">{agentName} learned from your send-back</span>
      <span className="ce-learned-t">{lesson.text}</span>
      <span className="small muted">Its words, from your note. It loads only if you keep it.</span>
      {done ? <span className="ce-learned-done">{done}</span> : (
        <span className="ce-learned-b"><button type="button" className="ce-cancel" disabled={busy} onClick={() => go(false)}>Not quite</button><button type="button" className="ce-go" disabled={busy} onClick={() => go(true)}>{busy ? "Saving…" : `Keep for ${agentName}`}</button></span>
      )}
    </section>
  );
}

/** Send back: one line for the agent, then its next revision comes back as a new card. */
function SendBack({ id, agentName, next, max, className, owner = false }: { id: string; agentName: string; next: number; max: number; className: string; owner?: boolean }) {
  const [open, setOpen] = useState(false);
  // Make this a rule? (saved rules slice 3, owner only): the note also waits on the job's rules page for the owner's Keep
  const [rule, setRule] = useState(false);
  const swipeSend = useSwipeDown<HTMLDivElement>({ onClose: () => setOpen(false), media: "(max-width: 760px)" });
  const [note, setNote] = useState("");
  const [toast, setToast] = useState<ActionResult | null>(null);
  const [busy, start] = useTransition();
  const btn = useRef<HTMLButtonElement>(null);
  const left = max - next;
  const go = () => {
    setOpen(false);
    const card = dimCard(btn.current);
    start(async () => {
      let r: ActionResult;
      try { r = await sendBackCard(id, note, owner && rule); } catch (e) { r = { ok: false, text: e instanceof Error ? e.message : "Something went wrong." }; }
      if (!r.ok) card?.restore(); else { setNote(""); setRule(false); }
      setToast(r);
    });
  };
  return (
    <>
      <button ref={btn} type="button" className={className} disabled={busy} onClick={() => setOpen(true)}><BackIcon />{busy ? "Sending…" : "Send back"}</button>
      {/* on <body>, so a card's entry animation (a transform) never becomes the sheet's frame */}
      {open && createPortal(
        <div className="modal-bg ce-sheet-bg" onClick={() => setOpen(false)}>
          <div ref={swipeSend} className="modal ce-sheet" role="dialog" aria-modal="true" aria-label={`Send back to ${agentName}`} onClick={(e) => e.stopPropagation()}>
            <span className="ce-grab" />
            <b className="ce-sheet-h">Send back to {agentName}</b>
            <span className="ce-sheet-p">{agentName} writes revision {next} with your note. Only the words change; who it goes to stays the same. {left > 0 ? `${left} more revision${left === 1 ? "" : "s"} after this one.` : "This is the last revision."}</span>
            <label className="ce-t">What should change?
              <textarea rows={3} value={note} maxLength={NOTE_MAX} placeholder="e.g. Lead with what they get. Half as long." onChange={(e) => setNote(e.target.value)} />
            </label>
            <span className="ce-chips">{NOTE_CHIPS.map((c) => <button key={c} type="button" className="ce-mini" onClick={() => setNote(note.trim() ? `${note.trim()} ${c}.` : `${c}.`)}>{c}</button>)}</span>
            {owner && <label className="ce-rule"><input type="checkbox" checked={rule} onChange={(e) => setRule(e.target.checked)} /> Make this a rule? <span>It waits on the job’s rules page for your Keep.</span></label>}
            <span className="ce-sheet-b"><button type="button" className="ce-cancel" onClick={() => setOpen(false)}>Cancel</button><button type="button" className="ce-go" disabled={!note.trim()} onClick={go}>Send back</button></span>
          </div>
        </div>, document.body,
      )}
      <Toast t={toast} onDone={() => setToast(null)} />
    </>
  );
}

const TALK_MAX = 1000;
const NO_TALK: TalkView = { ok: false, rows: [], used: 0, left: 0, spent: 0 };

/** Talk to <agent>: the thread under the card (full screen on a phone). Loads when it opens, never with the page. */
function TalkPanel({ id, agentName, onClose }: { id: string; agentName: string; onClose: (done?: ActionResult) => void }) {
  const [view, setView] = useState<TalkView | null>(null);
  const [msg, setMsg] = useState("");
  const [pending, setPending] = useState<string | null>(null);
  const [toast, setToast] = useState<ActionResult | null>(null);
  const [sending, startSend] = useTransition();
  const [revising, startRevise] = useTransition();
  const anchor = useRef<HTMLSpanElement>(null);
  // on a phone the panel is full screen, on <body> (a card's entry animation would otherwise be its frame)
  const [phone] = useState(() => typeof window !== "undefined" && window.matchMedia("(max-width: 760px)").matches);
  useEffect(() => {
    let live = true;
    openCardTalk(id).then((v) => { if (live) setView(v); }, (e: unknown) => { if (live) setView({ ...NO_TALK, text: e instanceof Error ? e.message : "Couldn’t open the talk." }); });
    return () => { live = false; };
  }, [id]);
  const send = () => {
    const text = msg.trim();
    if (!text || sending) return;
    setMsg(""); setPending(text);
    startSend(async () => {
      let v: TalkView;
      try { v = await talkOnCard(id, text); } catch (e) { v = { ...(view ?? NO_TALK), ok: false, text: e instanceof Error ? e.message : "Something went wrong." }; }
      setPending(null);
      if (!v.ok) {
        setToast({ ok: false, text: v.text ?? "Couldn’t send that." });
        if (!v.rows.some((r) => r.who === "person" && r.text === text)) setMsg(text);
        if (!v.rows.length && view) v = view;
      }
      setView(v);
    });
  };
  const revise = () => {
    const card = dimCard(anchor.current);
    startRevise(async () => {
      let r: ActionResult;
      try { r = await reviseWithTalk(id); } catch (e) { r = { ok: false, text: e instanceof Error ? e.message : "Something went wrong." }; }
      if (r.ok) { onClose(r); return; }
      card?.restore();
      setToast(r);
    });
  };
  const rows = view?.rows ?? [];
  const mine = rows.some((r) => r.who === "person");
  const head = view ? `About this draft · ${view.used} of ${view.used + view.left} messages${view.spent ? ` · $${view.spent.toFixed(2)} so far` : ""}` : "Opening…";
  const box = (
    <section className="ce-talk" role="dialog" aria-label={`Talk to ${agentName}`}>
      <div className="ce-talk-h">
        <button type="button" className="ce-talk-x" aria-label="Back to the card" onClick={() => onClose()}><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" aria-hidden="true"><path d="M15 6l-6 6 6 6" /></svg></button>
        <span className="ce-talk-t"><b>Talk to {agentName}</b><span>{head}</span></span>
      </div>
      <div className="ce-talk-log" aria-live="polite">
        <span className="ce-talk-note">{agentName} sees the draft and reads what it can read. It can’t send or change anything here.</span>
        {view && !view.ok && !rows.length && view.text && <span className="ce-talk-note">{view.text}</span>}
        {rows.map((r) => r.who === "person"
          ? <span key={r.id} className="ce-me">{r.text}</span>
          : <span key={r.id} className="ce-them"><b>{agentName}’s words</b>{r.text}</span>)}
        {pending && <span className="ce-me">{pending}</span>}
        {pending && <span className="ce-them ce-typing"><b>{agentName}’s words</b>Thinking…</span>}
      </div>
      <div className="ce-talk-f">
        <button type="button" className="ce-go ce-talk-go" disabled={!mine || sending || revising} onClick={revise}>{revising ? "Sending back…" : "Revise with this"}</button>
        <span className="ce-talk-in">
          <input aria-label={`Message ${agentName}`} placeholder={`Tell ${agentName} what you want…`} value={msg} maxLength={TALK_MAX} disabled={sending || revising || !view || view.left <= 0} onChange={(e) => setMsg(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); send(); } }} />
          <button type="button" className="ce-talk-send" aria-label="Send" disabled={!msg.trim() || sending || revising} onClick={send}><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M5 12h14M13 6l6 6-6 6" /></svg><span>Send</span></button>
        </span>
      </div>
    </section>
  );
  return (
    <>
      <span ref={anchor} hidden />
      {phone ? createPortal(box, document.body) : box}
      <Toast t={toast} onDone={() => setToast(null)} />
    </>
  );
}

/** Class names for the two places a card is drawn: a department card (`card`) and the Inbox's open card (`inbox`). */
const KIT = {
  card: { bar: "dp-btns ce-bar", edit: "dp-btn ce-chip", back: "dp-btn ce-chip", talk: "dp-btn ce-chip", go: "ce-go", cancel: "ce-cancel", acts: "ce-acts", box: "ce-box" },
  inbox: { bar: "ibx-foot ce-ibx-bar", edit: "ibx-btn", back: "ibx-btn", talk: "ibx-btn", go: "ibx-btn dark", cancel: "ibx-btn", acts: "ibx-foot ce-ibx-acts", box: "ce-box ce-ibx-box" },
} as const;

/**
 * `draft` is the card's read view; `lead` and `tail` are the buttons drawn before and after Edit in the card's bar,
 * `middle` anything between the draft and the bar. `edit` is null for a kind with no Edit (then the card is as before).
 */
export function CardEdit({ id, agentName, deptName, edit, draft, middle, lead, tail, kit = "card", sendBack = false, rev = null, owner = false }: { id: string; agentName: string; deptName: string | null; edit: { fields: CardField[]; locked: string } | null; draft: React.ReactNode; middle?: React.ReactNode; lead?: React.ReactNode; tail?: React.ReactNode; kit?: keyof typeof KIT; sendBack?: boolean; rev?: CardRevision | null; owner?: boolean }) {
  const k = KIT[kit];
  const [editing, setEditing] = useState(false);
  const [talking, setTalking] = useState(false);
  const [vals, setVals] = useState<Record<string, string>>({});
  const [teach, setTeach] = useState("");
  const [scope, setScope] = useState("agent");
  const [toast, setToast] = useState<ActionResult | null>(null);
  const [busy, start] = useTransition();
  const btn = useRef<HTMLButtonElement>(null);

  const open = () => { setVals(Object.fromEntries((edit?.fields ?? []).map((f) => [f.key, f.value]))); setEditing(true); };
  const changed = () => Object.fromEntries((edit?.fields ?? []).filter((f) => (vals[f.key] ?? f.value).trim() !== f.value.trim()).map((f) => [f.key, vals[f.key] ?? ""]));
  const save = () => {
    const edits = changed();
    if (!Object.keys(edits).length) { setToast({ ok: false, text: "Nothing was changed. Edit the words, or Cancel." }); return; }
    const card = dimCard(btn.current, "approve");
    start(async () => {
      let r: ActionResult;
      try { r = await approveEdited(id, edits, teach.trim() ? { text: teach, scope } : undefined); } catch (e) { r = { ok: false, text: e instanceof Error ? e.message : "Something went wrong." }; }
      if (!r.ok) card?.restore(); else setEditing(false);
      setToast(r);
    });
  };

  if (!editing || !edit) return (
    <>
      {rev?.lesson && <CardLesson id={id} agentName={agentName} lesson={rev.lesson} />}
      {rev && <RevisionBits rev={rev} />}
      {draft}
      {middle}
      <div className={k.bar}>
        {lead}
        {edit && <button type="button" className={k.edit} onClick={open}><PencilIcon />Edit</button>}
        {sendBack && <SendBack id={id} agentName={agentName} next={(rev?.n ?? 1) + 1} max={rev?.of ?? 3} className={k.back} owner={owner} />}
        {sendBack && <button type="button" className={`${k.talk} ce-talk-b`} aria-pressed={talking} aria-label={`Talk to ${agentName}`} onClick={() => setTalking(!talking)}><TalkIcon /><span>Talk<span className="ce-talk-who"> to {agentName}</span></span></button>}
        {tail}
      </div>
      {talking && <TalkPanel id={id} agentName={agentName} onClose={(done) => { setTalking(false); if (done) setToast(done); }} />}
      <Toast t={toast} onDone={() => setToast(null)} />
    </>
  );

  return (
    <>
      <div className={k.box}>
        {edit.fields.map((f) => (
          <label key={f.key} className="ce-f">{f.label}
            {f.kind === "text"
              ? <textarea rows={f.key === "body" || f.key === "description" ? 9 : 4} value={vals[f.key] ?? ""} disabled={busy} onChange={(e) => setVals({ ...vals, [f.key]: e.target.value })} />
              : <input value={vals[f.key] ?? ""} disabled={busy} onChange={(e) => setVals({ ...vals, [f.key]: e.target.value })} />}
          </label>
        ))}
      </div>
      <span className="ce-lock"><LockIcon />{edit.locked}</span>
      <span className="ce-teach" data-typed={teach.trim() ? "" : undefined}>
        <label className="ce-t">Teach {agentName} (optional)
          <input placeholder="e.g. Lead with what the customer gets" value={teach} maxLength={TEACH_MAX} disabled={busy} onChange={(e) => setTeach(e.target.value)} />
        </label>
        <label className="ce-t ce-who">Who follows it
          <Select label="Who follows it" value={scope} disabled={busy} onChange={setScope} options={[
            { value: "agent", label: agentName, icon: "bot" },
            ...(deptName ? [{ value: "department", label: `Everyone in ${deptName}`, icon: "users" }] : []),
            { value: "crew", label: "Everyone", icon: "users" },
          ]} />
        </label>
      </span>
      <div className={k.acts}>
        <button ref={btn} type="button" className={k.go} disabled={busy} onClick={save}>{busy ? "Approving…" : "Approve with my edits"}</button>
        <button type="button" className={k.cancel} disabled={busy} onClick={() => setEditing(false)}>Cancel</button>
      </div>
      <Toast t={toast} onDone={() => setToast(null)} />
    </>
  );
}
