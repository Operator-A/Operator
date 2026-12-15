"use client";
// Lessons on an agent's Desk (docs/learning.md, slice 2), ported from the approved mockup: a lesson the agent suggested (or
// a lead's send-back) waits with the evidence it rests on, in code's words, each linked; Discard, Keep for <agent>, or
// Keep for… with the picker (the agent only, its department, everyone, a Handbook draft). Kept ones list below. Then
// "Since its last run": what its next work run is handed. A lesson is a note: nothing here sends, buys or grants anything.
import Link from "next/link";
import { useEffect, useState } from "react";
import { EVIDENCE_CAPS, keepChoices, keepNeedsOwner, keptWhereWords, type DeskSince, type EffectView, type Evidence, type KeepWhere, type LessonView } from "@/core/learning-rules";
import { Select } from "@/dashboard/components/select";
import { useSwipeDown } from "@/dashboard/components/sheetTouch";

type Result = { ok: boolean; text: string };

/** "Dec 9" in the business's time zone. */
const day = (at: string, tz: string) => { try { return new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", timeZone: tz }).format(new Date(at)); } catch { return ""; } };

const MARKS = { ok: "✓", no: "✕", num: "●" } as const;

/** The Keep picker: inline under the lesson on a wide screen, a sheet from the bottom on a phone. */
export function KeepPicker({ agentName, deptName, owner, busy, onKeep, onClose, skills, onSkill }: {
  agentName: string; deptName: string | null; owner: boolean; busy: boolean; onKeep: (w: KeepWhere) => void; onClose: () => void;
  /** Skills slice 2: "Add to a skill" makes the lesson the last step of one of the agent's skills (owner only). */
  skills?: { id: string; title: string }[]; onSkill?: (skillId: string) => void;
}) {
  const [pick, setPick] = useState<KeepWhere | "skill">("agent");
  const [skill, setSkill] = useState(skills?.[0]?.id ?? "");
  const choices = keepChoices(agentName, deptName);
  const canSkill = !!skills?.length && !!onSkill;
  const swipe = useSwipeDown<HTMLDivElement>({ onClose, media: "(max-width: 720px)" });
  return (
    <>
      <div className="ls-scrim" onClick={onClose} aria-hidden="true" />
      <div ref={swipe} className="ls-sheet" role="dialog" aria-label={`Keep ${agentName}’s lesson for…`} onKeyDown={(e) => { if (e.key === "Escape") onClose(); }}>
        <b className="ls-sheet-h">Keep {agentName}’s lesson for…</b>
        <div className="ls-opts" role="radiogroup">
          {choices.map((c) => {
            const off = c.owner && !owner;
            return (
              <button key={c.where} type="button" role="radio" aria-checked={pick === c.where} className={pick === c.where ? "on" : ""} disabled={off} onClick={() => setPick(c.where)}>
                <b>{c.label}</b><span>{off ? `${c.sub.replace(/ · owner$/, "")} · only the owner` : c.sub}</span>
              </button>
            );
          })}
          {canSkill && (
            <button type="button" role="radio" aria-checked={pick === "skill"} className={pick === "skill" ? "on" : ""} disabled={!owner} onClick={() => setPick("skill")}>
              <b>Add to a skill</b><span>{owner ? `A new last step in one of ${agentName}’s skills, as a new version · owner` : "A new last step in a skill · only the owner"}</span>
            </button>
          )}
        </div>
        {pick === "skill" && canSkill && (
          <div className="ls-skill"><span>Skill</span>
            <Select label="Skill" value={skill} onChange={setSkill} options={skills!.map((k) => ({ value: k.id, label: k.title, icon: "book-open" }))} />
          </div>
        )}
        <span className="ls-row">
          <button type="button" className="ls-btn" onClick={onClose}>Cancel</button>
          <button type="button" className="ls-btn dark" disabled={busy || (pick === "skill" ? !owner || !skill : choices.find((c) => c.where === pick)?.owner && !owner)} onClick={() => (pick === "skill" ? onSkill?.(skill) : onKeep(pick))}>{busy ? "Keeping…" : pick === "skill" ? "Add to skill" : "Keep"}</button>
        </span>
      </div>
    </>
  );
}

/** One waiting lesson, as on the Desk mockup. */
type ToSkill = { skills: { id: string; title: string }[]; add: (lessonId: string, skillId: string) => Promise<Result> } | null;

function Waiting({ l, name, deptName, tz, owner, keep, discard, busy, run, toSkill }: {
  l: LessonView; name: string; deptName: string | null; tz: string; owner: boolean; busy: boolean; toSkill: ToSkill;
  keep: ((id: string, where: KeepWhere) => Promise<Result>) | null; discard: ((id: string) => Promise<Result>) | null;
  run: (fn: () => Promise<Result>, key?: string) => void;
}) {
  const [picking, setPicking] = useState(false);
  return (
    <div className="ls-wait">
      <span className="ls-meta"><span className="ls-chip">Waits for Keep</span><span>{l.tag} · {day(l.at, tz)}{l.dropsOff ? ` · drops off ${day(l.dropsOff, tz)}` : ""}</span></span>
      <b className="ls-text">{l.text}</b>
      {l.items.length > 0 && (
        <span className="ls-ev">
          {l.items.map((e, i) => (
            <span key={i}><b className={`ls-m ${e.mark}`}>{MARKS[e.mark]}</b> {e.text}{e.href && <> <Link href={e.href}>{e.href.startsWith("/runs/") ? "Run ›" : "Card ›"}</Link></>}</span>
          ))}
        </span>
      )}
      {keep && discard && (
        <span className="ls-row">
          <button type="button" className="ls-btn" disabled={busy} onClick={() => run(() => discard(l.id), `ls-${l.id}`)}>Discard</button>
          <button type="button" className="ls-btn" disabled={busy} aria-expanded={picking} onClick={() => setPicking(true)}>Keep for…</button>
          <button type="button" className="ls-btn dark" disabled={busy} onClick={() => run(() => keep(l.id, "agent"), `ls-${l.id}`)}>Keep for {name}</button>
        </span>
      )}
      {picking && keep && (
        <KeepPicker agentName={name} deptName={deptName} owner={owner} busy={busy} onClose={() => setPicking(false)}
          onKeep={(w) => run(async () => { const r = await keep(l.id, w); if (r.ok) setPicking(false); return r; }, `ls-${l.id}`)}
          skills={toSkill?.skills} onSkill={toSkill ? (sid) => run(async () => { const r = await toSkill.add(l.id, sid); if (r.ok) setPicking(false); return r; }, `ls-${l.id}`) : undefined} />
      )}
    </div>
  );
}

export function Lessons({ lessons, since: readSince, name, deptName, tz, owner, keep, discard, forget, busy, run, toSkill = null }: {
  lessons: { waiting: LessonView[]; kept: (LessonView & { effect?: EffectView | null })[] } | null; since: () => Promise<DeskSince>; name: string; deptName: string | null; tz: string;
  /** The member is the owner: the department, everyone and Handbook choices are theirs. */
  owner: boolean;
  keep: ((id: string, where: KeepWhere) => Promise<Result>) | null; discard: ((id: string) => Promise<Result>) | null;
  /** Forget on a kept lesson (an approver, as on any memory line). */
  forget: ((id: string) => Promise<Result>) | null;
  busy: boolean; run: (fn: () => Promise<Result>, key?: string) => void;
  /** Skills slice 2: the agent's skills a waiting lesson can be added to (owner only). */
  toSkill?: ToSkill;
}) {
  // read once when the Desk opens, never on the page load (docs/speed.md rule 16)
  const [since, setSince] = useState<Evidence[] | null>(null);
  const [effects, setEffects] = useState<Record<string, EffectView>>({});
  useEffect(() => { let on = true; readSince().then((d) => { if (on) { setSince(d.since); setEffects(d.effects); } }, () => { if (on) setSince([]); }); return () => { on = false; }; }, [readSince]);
  const waiting = lessons?.waiting ?? [], kept = lessons?.kept ?? [];
  const waitWords = waiting.length ? `${waiting.length} wait${waiting.length === 1 ? "s" : ""} for you` : "None waiting";
  return (
    <>
      <section className="dk-card ls" aria-labelledby="ls-h" id="lessons">
        <span className="dk-h"><h2 id="ls-h">Lessons</h2><span className="dk-sub">{lessons ? `${waitWords} · ${kept.length} kept` : "Not set up yet"}</span></span>
        {lessons && !waiting.length && !kept.length && <span className="dk-sub">None yet. After a run, {name} may suggest one lesson from what happened to its work; it waits here for your Keep.</span>}
        {waiting.map((l) => <Waiting key={l.id} l={l} name={name} deptName={deptName} tz={tz} owner={owner} keep={keep} discard={discard} busy={busy} run={run} toSkill={toSkill} />)}
        {kept.map((k) => { const effect = effects[k.id] ?? k.effect; return (
          <div key={k.id} className="ls-kept">
            <span className="ls-kt">{k.text}</span>
            <span className="ls-km"><span className="dk-sub">Kept {day(k.at, tz)} · {keptWhereWords(k.kept!, name, deptName)}</span><span className="ls-sp" />
              {/* Did it help (slice 3): before → after, worked out in code; a Handbook draft isn't loading, so it isn't weighed */}
              {effect && <span className="ls-eff"><span>{effect.measure}</span><b className={`ln-tone ${effect.tone}`}>{effect.change}</b></span>}
              {/* a lesson kept for a department or everyone is the owner's to forget */}
              {forget && k.kept !== "handbook" && (owner || !keepNeedsOwner(k.kept ?? "agent")) && <button type="button" className="dk-ghost" disabled={busy} aria-label={`Forget: ${k.text}`} onClick={() => run(() => forget(k.id), `ls-${k.id}`)}>Forget</button>}</span>
          </div>
        ); })}
      </section>

      <section className="ls-since" aria-labelledby="ls-sh">
        <span className="dk-h"><h2 id="ls-sh">Since its last run</h2><span className="dk-sub">What {name}’s next run is handed, as information</span></span>
        {since === null ? <span className="dk-sub">Reading…</span>
          : since.length ? <span className="ls-lines">{since.map((e) => <span key={e.id}>{e.text}</span>)}</span>
          : <span className="dk-sub">Nothing new since its last run.</span>}
        <span className="ls-foot">At most {EVIDENCE_CAPS.items} lines. A lesson {name} suggests must point to one of these.</span>
      </section>
    </>
  );
}
