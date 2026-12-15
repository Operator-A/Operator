"use client";
// The walk's client pieces (brand book onboarding slices 2 and 3, decided 2026-12-03): Keep and continue keeps the
// waiting draft (owner only, checked again by keepBrand) and moves on to the next open section; OwnPaste reads the
// reply pasted from the founder's own AI. The action revalidates; the browser only
// navigates, never refreshes (docs/speed.md).
import Link from "next/link";
import { useState, useTransition, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { keepBrand, pasteBrand } from "@/dashboard/brandActions";
import { useSwipeDown } from "@/dashboard/components/sheetTouch";

export function WalkKeep({ draftId, owner, next, editHref, finish }: { draftId: string | null; owner: boolean; next: string; editHref: string; finish?: () => Promise<{ ok: boolean; href?: string }> }) {
  const [msg, setMsg] = useState("");
  const [busy, run] = useTransition();
  const router = useRouter();
  const can = !!draftId && owner;
  const keep = () => run(async () => {
    if (!draftId) return;
    const r = await keepBrand(draftId);
    if (!r.ok) { setMsg(r.text); return; }
    // the walk's last section in setup also ends setup, as Finish later does
    const href = finish ? (await finish()).href ?? next : next;
    if (href.startsWith("/") && !href.startsWith("//")) router.push(href);
  });
  return (
    <>
      <div className="bw-btns">
        <button type="button" className={`bw-keep${can ? " on" : ""}`} disabled={!can || busy} title={draftId && !owner ? "Only an owner can keep a draft" : undefined} onClick={keep}>{busy ? "Keeping…" : "Keep and continue"}</button>
        {draftId ? <Link href={editHref} className="bw-edit on">Edit</Link> : <span className="bw-edit">Edit</span>}
      </div>
      {draftId && !owner && <span className="bw-p">An owner keeps each section.</span>}
      {msg && <span className="bb-msg no" role="status">{msg}</span>}
    </>
  );
}

/**
 * Use your own AI's paste box (brand book onboarding slice 3, ported from the mockup's "Use your own AI: the walk"):
 * the founder pastes their AI's last reply; pasteBrand reads only its last JSON block, checks it against the
 * section and saves a draft; the draft shows here with Keep and continue. A draft waiting already shows on load.
 */
export function OwnPaste({ section, title, owner, approver, waiting, next, editHref, finish }: {
  section: string; title: string; owner: boolean; approver: boolean; waiting: { id: string; lines: string[] } | null; next: string; editHref: string;
  finish?: () => Promise<{ ok: boolean; href?: string }>;
}) {
  const [text, setText] = useState("");
  const [got, setGot] = useState(waiting);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, run] = useTransition();
  const read = () => run(async () => {
    const r = await pasteBrand(section, text);
    setMsg({ ok: r.ok, text: r.text });
    if (r.ok && r.id) { setGot({ id: r.id, lines: r.lines ?? [] }); setText(""); }
  });
  return (
    <>
      <label htmlFor="bw-paste" className="sr-only">Your AI&apos;s last reply</label>
      <textarea id="bw-paste" className="bw-paste" maxLength={30000} value={text} onChange={(e) => setText(e.target.value)} placeholder={approver ? "Paste the whole reply, or just the block at the end" : "Only approvers can paste a draft"} disabled={!approver || busy} />
      <button type="button" className="bw-read" disabled={!approver || busy || !text.trim()} onClick={read}>{busy ? "Reading…" : "Read it"}</button>
      {msg && !msg.ok && <span className="bb-msg no" role="status">{msg.text}</span>}
      {got ? (
        <div className="bw-panel">
          <span className="bw-lab">Draft · {title}</span>
          <ul className="bbi-lines">{got.lines.map((x, i) => <li key={i}>{x}</li>)}</ul>
          <WalkKeep draftId={got.id} owner={owner} next={next} editHref={editHref} finish={finish} />
        </div>
      ) : <p className="bw-p">We read only the block at the end and check it fits the section. Nothing counts until you keep it.</p>}
    </>
  );
}

export interface SheetStep { id: string; n: number; title: string; state: "kept" | "now" | "draft" | "open" | "locked"; href: string }

const CHEV = <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" aria-hidden="true"><path d="M6 9l6 6 6-6" /></svg>;
const STATE: Record<SheetStep["state"], string> = { now: "Now", kept: "Kept", draft: "Draft", open: "", locked: "Later" };

/**
 * The walk's section bar on a phone (decided 2026-12-09, the approved phone mockup): one button with the section, the
 * question and where it sits in the book, in place of the title line, the chips and the heading. It opens a sheet with
 * this section's questions, every section, the cost line and the other way to do it. Hidden on a wide screen (CSS).
 */
export function WalkBar({ n, title, sub, questions, steps, note, other, later }: {
  n: number; title: string; sub: string; questions: { q: string; state: string }[]; steps: SheetStep[]; note: string;
  other: ReactNode; later: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const swipe = useSwipeDown<HTMLDivElement>({ onClose: () => setOpen(false) });
  return (
    <div className="bw-pbar">
      <button type="button" className="bw-pb" aria-haspopup="dialog" aria-expanded={open} onClick={() => setOpen(true)}>
        <span className="bw-pn">{n}</span>
        <span className="bw-pt"><b>{title}</b><span>{sub}</span></span>
        {CHEV}
      </button>
      {later}
      {open && (
        <div className="bw-sheet" role="dialog" aria-modal="true" aria-label="Sections and questions">
          <button type="button" className="bw-sheet-bg" aria-label="Close" onClick={() => setOpen(false)} />
          <div ref={swipe} className="bw-sheet-in">
            <span className="bw-grab" aria-hidden="true" />
            {questions.length > 0 && (
              <div className="bw-sg">
                <span className="bw-lab">{title} · the questions</span>
                <ol className="bw-qs">{questions.map((q, i) => <li key={i} className={q.state}>{q.q}</li>)}</ol>
              </div>
            )}
            <div className="bw-sg">
              <span className="bw-lab">Sections</span>
              {steps.map((s) => s.state === "now"
                ? <button key={s.id} type="button" className="bw-ss now" aria-current="step" onClick={() => setOpen(false)}><i>{s.n}</i><span>{s.title}</span><em>{STATE.now}</em></button>
                : <Link key={s.id} href={s.href} className={`bw-ss ${s.state}`} onClick={() => setOpen(false)}><i>{s.state === "kept" ? "✓" : s.n}</i><span>{s.title}</span><em>{STATE[s.state]}</em></Link>)}
            </div>
            {note && <p className="bw-note">{note}</p>}
            {other}
          </div>
        </div>
      )}
    </div>
  );
}
