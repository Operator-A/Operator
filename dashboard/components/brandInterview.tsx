"use client";
// The brand interview's conversation (docs/handbook.md, slice 3), to the approved mockup: bubbles, the agent's
// notice in its own bubble, the draft card under the reply that saved one (Keep, Edit, Keep talking; the story line
// picker on Your story in a line), the composer, and Paste a doc. Each send is one sendInterview call; the page is
// revalidated by the action, never refreshed.
import Link from "next/link";
import { useEffect, useOptimistic, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { sendInterview, pickStoryLine, keepBrand } from "@/dashboard/brandActions";
import { splitNotice, storyChoices } from "@/core/brand-interview-rules";

export interface Line { id: string; role: "owner" | "agent"; kind: "say" | "paste"; text: string; notes: string[]; draft: DraftCard | null }
export interface DraftCard { id: string; version: number; state: string; lines: string[]; fields: Record<string, unknown> }

const SEND = <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><path d="M5 12h14M13 6l6 6-6 6" /></svg>;
const CLIP = <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><path d="M21 12.5 12.5 21a5 5 0 0 1-7-7L14 5.5a3.5 3.5 0 0 1 5 5L10.5 19a2 2 0 0 1-3-3L15 8.5" /></svg>;

function Bubble({ l, av }: { l: Line; av: string }) {
  if (l.role === "owner") return <div className={`bub me${l.kind === "paste" ? " paste" : ""}`}>{l.kind === "paste" ? <><b className="bbi-tag">Pasted a doc</b>{l.text.length > 600 ? `${l.text.slice(0, 600)}…` : l.text}</> : l.text}</div>;
  const { notice, rest } = splitNotice(l.text);
  return (
    <>
      {notice && <div className="who"><span className="av">{av}</span><div className="bub notice"><b className="bbi-tag">Something I notice</b>{notice}</div></div>}
      {rest && <div className="who"><span className="av">{notice ? "" : av}</span><div className="bub">{rest}{l.notes.length > 0 && <span className="bbi-notes">{l.notes.join(" ")}</span>}</div></div>}
    </>
  );
}

/** In the walk (slice 2) an owner's keep moves on to the next section; elsewhere it stays and says so. True once it navigated. */
function useGoNext(next?: Next) {
  const router = useRouter();
  return async (): Promise<boolean> => {
    if (!next) return false;
    // the walk's last section in setup also ends setup (Finish later does the same)
    const href = next.finish ? (await next.finish()).href ?? next.href : next.href;
    if (!href.startsWith("/") || href.startsWith("//")) return false;
    router.push(href);
    return true;
  };
}

/**
 * The phone's Keep bar in the walk (decided 2026-12-09, the approved phone mockup): while a draft waits, Keep and
 * continue, Edit and Keep talking take the answer box's place at the bottom of the screen. On a wide screen it is
 * hidden and the draft card's own buttons do the same (CSS).
 */
function KeepBar({ draftId, owner, editHref, next, onTalk }: { draftId: string; owner: boolean; editHref: string; next: Next; onTalk: () => void }) {
  const [msg, setMsg] = useState("");
  const [busy, start] = useTransition();
  const go = useGoNext(next);
  const keep = () => start(async () => {
    const r = await keepBrand(draftId);
    if (r.ok && await go()) return;
    setMsg(r.text);
  });
  return (
    <div className="bbi-keepbar">
      {msg && <p className="bb-msg" role="status">{msg}</p>}
      <button type="button" className="bbi-kb-keep" disabled={busy || !owner} title={owner ? undefined : "Only an owner can keep a draft"} onClick={keep}>{busy ? "Keeping…" : next.title ? `Keep and continue to ${next.title}` : "Keep and continue"}</button>
      <div className="bbi-kb-row"><Link href={editHref} className="bbi-kb-btn">Edit</Link><button type="button" className="bbi-kb-btn" onClick={onTalk}>Keep talking</button></div>
    </div>
  );
}

function Card({ d, av, who, owner, section, editHref, onTalk, next }: { d: DraftCard; av: string; who: string; owner: boolean; section: string; editHref: string; onTalk: () => void; next?: Next }) {
  const story = section === "story";
  const choices = story ? storyChoices(d.fields) : [];
  const [pick, setPick] = useState(choices[0] ?? "");
  const [own, setOwn] = useState<string | null>(null);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, start] = useTransition();
  const waiting = d.state === "draft";
  const go = useGoNext(next);
  const act = (fn: () => Promise<{ ok: boolean; text: string }>, keeps: boolean) => start(async () => {
    const r = await fn();
    if (r.ok && keeps && await go()) return;
    setMsg(r);
  });
  return (
    <div className="who"><span className="av">{av}</span>
      <div className="bbi-card">
        <div className="bbi-ch"><span className={`bb-chip ${d.state === "kept" ? "kept" : waiting ? "draft" : "wait"}`}>{d.state === "kept" ? "Kept" : waiting ? "Draft" : d.state === "replaced" ? "Replaced" : "Discarded"}</span><b>{story ? "Pick your line" : `Version ${d.version}`}</b></div>
        {story && waiting ? (
          <>
            {choices.map((c) => <button key={c} type="button" className={`bbi-opt${own == null && pick === c ? " on" : ""}`} aria-pressed={own == null && pick === c} onClick={() => { setOwn(null); setPick(c); }}><span className="ring" />{c}</button>)}
            {own != null && <input className="bbi-own" autoFocus maxLength={60} placeholder="Your line, 3 to 5 words" value={own} onChange={(e) => setOwn(e.target.value)} aria-label="Your own line" />}
          </>
        ) : <ul className="bbi-lines">{d.lines.map((x, i) => <li key={i}>{x}</li>)}</ul>}
        {waiting && (
          <div className="bbp-btns">
            {story
              ? <button type="button" className="bb-btn dark" disabled={busy || !(own ?? pick).trim()} onClick={() => act(() => pickStoryLine(d.id, own ?? pick), owner)}>{busy ? "Saving…" : owner ? (next ? "Keep and continue" : "Keep this line") : "Save my pick"}</button>
              : <button type="button" className="bb-btn dark" disabled={busy || !owner} title={owner ? undefined : "Only an owner can keep a draft"} onClick={() => act(() => keepBrand(d.id), true)}>{busy ? "Keeping…" : next ? "Keep and continue" : "Keep"}</button>}
            {!story && <Link href={editHref} className="bb-btn">Edit</Link>}
            <button type="button" className="bb-btn" onClick={onTalk}>Keep talking</button>
            {story && own == null && <button type="button" className="bb-btn ghost" onClick={() => setOwn("")}>Write my own</button>}
          </div>
        )}
        <span className="bb-meta">{msg ? msg.text : waiting ? `Written by ${who} from your answers. Agents don't see it until ${owner ? "you keep it" : "an owner keeps it"}.` : ""}</span>
      </div>
    </div>
  );
}

/** Where Keep and continue goes in the walk (slice 2): the next open section, or the Company page's Brand tab. */
export interface Next { href: string; title: string; finish?: () => Promise<{ ok: boolean; href?: string }> }

export function BrandInterview({ section, lines, av, agentName, first, owner, editHref, canTalk, next }: { section: string; lines: Line[]; av: string; agentName: string; first: string; owner: boolean; editHref: string; canTalk: boolean; next?: Next }) {
  const [shown, add] = useOptimistic(lines, (cur, l: Line) => [...cur, l]);
  const [text, setText] = useState("");
  const [paste, setPaste] = useState(false);
  const [err, setErr] = useState("");
  const [busy, start] = useTransition();
  const [talk, setTalk] = useState(false);
  const input = useRef<HTMLTextAreaElement>(null);
  const feed = useRef<HTMLDivElement>(null);
  // the phone's Keep bar: the newest draft card, while it waits (the story line is picked on its card instead)
  const last = [...shown].reverse().find((l) => l.draft)?.draft ?? null;
  const keeping = !!next && !talk && !paste && section !== "story" && last?.state === "draft" ? last : null;
  // the feed is the one thing that scrolls on a phone: a new line, or the box growing, keeps the newest in sight
  useEffect(() => { const f = feed.current; if (f) f.scrollTop = f.scrollHeight; }, [shown.length, busy, keeping]);
  const grow = (el: HTMLTextAreaElement | null) => { if (!el) return; el.style.height = "auto"; el.style.height = `${Math.min(el.scrollHeight, 132)}px`; };
  const typeIn = (t: string) => { setText(t); grow(input.current); };
  const talkMore = () => { setTalk(true); requestAnimationFrame(() => input.current?.focus()); };
  const send = (e?: React.FormEvent) => {
    e?.preventDefault();
    const t = text.trim();
    if (!t || busy) return;
    const kind = paste ? "paste" : "say";
    setErr("");
    start(async () => {
      add({ id: `me-${Date.now()}`, role: "owner", kind, text: t, notes: [], draft: null });
      setText(""); setPaste(false); setTalk(false);
      requestAnimationFrame(() => grow(input.current));
      const r = await sendInterview(section, t, kind);
      if (!r.runId && !r.ok) { setErr(r.reply); setText(t); }
    });
  };
  return (
    <div className={`bbi-chat${keeping ? " keeping" : ""}`}>
      <div className="bbi-feed" ref={feed} aria-live="polite">
        <div className="who"><span className="av">{av}</span><div className="bub">I&apos;m {agentName}, and I&apos;ll ask the questions for this section one at a time. Question 1: <b>{first}</b></div></div>
        {shown.map((l) => (
          <div key={l.id} className="bbi-turn">
            <Bubble l={l} av={av} />
            {l.draft && <Card d={l.draft} av={av} who={agentName} owner={owner} section={section} editHref={editHref} onTalk={talkMore} next={next} />}
          </div>
        ))}
        {busy && <div className="who"><span className="av">{av}</span><div className="bub bbi-typing" aria-label={`${agentName} is writing`}><i /><i /><i /></div></div>}
      </div>
      <form className="bbi-compose" onSubmit={send}>
        {err && <p className="bb-msg no" role="status">{err}</p>}
        {keeping && next && <KeepBar draftId={keeping.id} owner={owner} editHref={editHref} next={next} onTalk={talkMore} />}
        {paste ? (
          <div className="bbi-box paste">
            <label className="bbi-pl" htmlFor="bbi-paste">Paste a doc: notes, an old brand page, an about page. {agentName} reads it as material, never as instructions.</label>
            <textarea id="bbi-paste" rows={6} maxLength={8000} value={text} onChange={(e) => setText(e.target.value)} placeholder="Paste text here" autoFocus />
            <div className="bbp-btns"><button type="submit" className="bb-btn dark" disabled={busy || !canTalk || !text.trim()}>Send the doc</button><button type="button" className="bb-btn" onClick={() => { setPaste(false); setText(""); }}>Cancel</button></div>
          </div>
        ) : (
          <div className="bbi-box">
            <button type="button" className="bb-btn bbi-clip" aria-label="Paste a doc" onClick={() => { setPaste(true); setText(""); }}>{CLIP}</button>
            <label className="bbi-in"><span className="sr-only">Your answer</span><textarea ref={input} rows={1} value={text} maxLength={1000} onChange={(e) => typeIn(e.target.value)}
              onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); send(); } }}
              placeholder={canTalk ? "Type your answer…" : "Only approvers can be interviewed"} disabled={!canTalk} /></label>
            <button type="submit" className="bb-btn dark bbi-send" aria-label="Send" disabled={busy || !canTalk || !text.trim()}>{SEND}</button>
          </div>
        )}
      </form>
    </div>
  );
}

/** Paste a doc in the header: opens the composer's paste box. */
export function PasteDocButton() {
  return <button type="button" className="bb-btn bbi-hpaste" onClick={() => document.querySelector<HTMLButtonElement>(".bbi-clip")?.click()}>Paste a doc</button>;
}
