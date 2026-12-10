"use client";
// The Monday card "What your team learned" (docs/learning.md, slice 3), ported from the approved mockup's desktop Inbox and
// phone card: every lesson on this week's card with its evidence in code's words, Discard or Keep… (the same picker as the
// Desk: the agent only, its department, everyone, a Handbook draft), then Did it help for lessons kept in the last 8 weeks,
// worked out in code. A lesson is a note: nothing here sends, buys or grants anything.
import Link from "next/link";
import { useState, useTransition } from "react";
import { Toast } from "@/dashboard/components/client";
import { KeepPicker } from "@/dashboard/components/lessons";
import { EFFECT, LESSON_CAPS, type KeepWhere } from "@/core/learning-rules";
import type { LearnedData, LearnedLesson } from "@/dashboard/learned";

type Result = { ok: boolean; text: string };
const MARKS = { ok: "✓", no: "✕", num: "●" } as const;
const TINTS = 5;
const tint = (s: string) => [...s].reduce((t, c) => t + c.charCodeAt(0), 0) % TINTS;
const ini = (s: string) => (s.trim()[0] ?? "?").toUpperCase();
const day = (at: string, tz: string) => { try { return new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", timeZone: tz }).format(new Date(at)); } catch { return ""; } };
const BULB = <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M9 18h6M10 21h4M12 3a6 6 0 0 0-4 10.5c.7.7 1 1.5 1 2.5h6c0-1 .3-1.8 1-2.5A6 6 0 0 0 12 3z" /></svg>;

function Row({ l, tz, owner, keep, discard, busy, run }: {
  l: LearnedLesson; tz: string; owner: boolean; busy: boolean;
  keep: ((id: string, where: KeepWhere) => Promise<Result>) | null; discard: ((id: string) => Promise<Result>) | null;
  run: (fn: () => Promise<Result>) => void;
}) {
  const [picking, setPicking] = useState(false);
  const [ev, setEv] = useState(false);
  const v = l.view;
  const outside = v.tag === "From outside";
  return (
    <div className="ln-row">
      <span className="ln-who"><span className={`ibx-av t${tint(l.name)}`} aria-hidden="true">{ini(l.name)}</span><span><b>{l.name}</b><span>{l.role}</span></span></span>
      <span className="ln-body">
        <span className="ln-meta"><span className={"ln-tag" + (outside ? " out" : "")}>{v.tag}</span><span>Suggested {day(v.at, tz)}{v.dropsOff ? ` · drops off ${day(v.dropsOff, tz)}` : ""}</span></span>
        <b className="ln-text">{v.text}</b>
        {v.items.length > 0 && <>
          <button type="button" className="ln-evbtn" aria-expanded={ev} onClick={() => setEv(!ev)}>{ev ? "Hide why" : `Because: ${v.items.length} thing${v.items.length === 1 ? "" : "s"} from your records`}</button>
          <span className="ln-ev" data-open={ev ? "1" : "0"}>
            <span className="ln-evh">Because, from your records</span>
            {v.items.map((e, i) => (
              <span key={i}><b className={`ls-m ${e.mark}`}>{MARKS[e.mark]}</b><span>{e.text}{e.href && <> <Link href={e.href}>{e.href.startsWith("/runs/") ? "Run ›" : "Card ›"}</Link></>}</span></span>
            ))}
          </span>
        </>}
      </span>
      <span className="ln-act">
        {keep && discard ? (picking ? null : 
          <span className="ls-row">
            <button type="button" className="ls-btn" disabled={busy} onClick={() => run(() => discard(v.id))}>Discard</button>
            <button type="button" className="ls-btn dark" disabled={busy} aria-expanded={picking} onClick={() => setPicking(true)}>Keep…</button>
          </span>
        ) : <span className="ln-ro">An approver keeps or discards it.</span>}
        {picking && keep && (
          <KeepPicker agentName={l.name} deptName={l.deptName} owner={owner} busy={busy} onClose={() => setPicking(false)}
            onKeep={(w) => run(async () => { const r = await keep(v.id, w); if (r.ok) setPicking(false); return r; })} />
        )}
      </span>
    </div>
  );
}

export function Learned({ d, tz, owner, keep, discard, forget }: {
  d: LearnedData; tz: string; owner: boolean;
  keep: ((id: string, where: KeepWhere) => Promise<Result>) | null; discard: ((id: string) => Promise<Result>) | null;
  forget: ((id: string) => Promise<Result>) | null;
}) {
  const [busy, start] = useTransition();
  const [toast, setToast] = useState<Result | null>(null);
  const run = (fn: () => Promise<Result>) => start(async () => { try { setToast(await fn()); } catch (e) { setToast({ ok: false, text: e instanceof Error ? e.message : String(e) }); } });
  const laterNames = [...new Map(d.later.map((l) => [l.agentId, l.name])).entries()];
  return (
    <div className="ln-wrap">
      <section className="ln" aria-label="What your team learned">
        <div className="ln-head">
          <span className="ln-ic" aria-hidden="true">{BULB}</span>
          <span className="ln-ht"><h2>What your team learned</h2><span>{!d.ok ? "Not set up yet" : d.week ?? "No card this week"}</span></span>
          <span className="ibx-sp" />
          <span className="ln-drop">A lesson waits {LESSON_CAPS.days} days, then drops off</span>
        </div>
        {d.onCard.map((l) => <Row key={l.view.id} l={l} tz={tz} owner={owner} keep={keep} discard={discard} busy={busy} run={run} />)}
        {d.ok && !d.onCard.length && <div className="ln-none">Nothing on this week’s card. Each Monday at 8 AM it lists the lessons your agents suggested that still wait.</div>}
        {d.later.length > 0 && (
          <div className="ln-later">{d.later.length} more suggested since Monday, on next week’s card. Look now on {laterNames.map(([id, name], i) => <span key={id}>{i ? ", " : ""}<Link href={`/agents/${id}?tab=desk#lessons`}>{name}’s Desk</Link></span>)}.</div>
        )}
        <div className="ln-foot">
          <span className="ln-fh"><b>Did it help?</b><span>Lessons you kept, {EFFECT.days} days before and after. Worked out from your records.</span></span>
          {d.kept.length ? d.kept.map((k) => (
            <div key={k.view.id} className="ln-kept">
              <span className="ln-kt"><span className={`ibx-av sm t${tint(k.name)}`} aria-hidden="true">{ini(k.name)}</span><span>{k.view.text}</span></span>
              <span className="ln-kw">{k.where}</span>
              <span className="ln-kc">
                <span>{k.effect?.measure ?? "Can’t be read right now"}</span>
                <b className={`ln-tone ${k.effect?.tone ?? "early"}`}>{k.effect?.change ?? ""}</b>
                {k.effect?.worse && forget && <button type="button" className="dk-ghost" disabled={busy} aria-label={`Forget: ${k.view.text}`} onClick={() => run(() => forget(k.view.id))}>Forget</button>}
              </span>
            </div>
          )) : <span className="ln-none">No lessons kept in the last 8 weeks yet.</span>}
        </div>
      </section>
      <p className="ln-note">A lesson is a note, never permission: it can’t raise a cap, add a recipient or change what an agent may do. Keeping one for its agent alone needs an approver; a department, everyone or the Handbook needs you, the owner.</p>
      <Toast t={toast} onDone={() => setToast(null)} />
    </div>
  );
}
