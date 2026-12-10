"use client";
// An agent's Desk tab (docs/desk.md, agent desk slice 1), ported from the approved mockup: where it left off
// (the owner may edit it), its lessons and what its next run is handed (docs/learning.md, slice 2: dashboard/components/lessons.tsx),
// its notebook (Forget, + Add a line) and its
// past work (each run with the shared Rate row, docs/learning.md), its files (slice 2: the owner adds and removes, any member downloads). Its how-tos became skills (docs/skills.md, skills
// library slice 1): the agent page's Skills tab. Nothing here can send, buy or change anything outside.
import Link from "next/link";
import { useRef, useState } from "react";
import type { DeskView } from "@/core/desk";
import type { Rated } from "@/core/learning-rules";
import type { DeskSince, KeepWhere } from "@/core/learning-rules";
import { RateRow, type RateSave } from "./rateRow";
import { Lessons } from "./lessons";
import { MAX_LEFT_OFF, DESK_CAPS, FILE_KINDS, extOf, sizeWords, usedWords, type DeskFile } from "@/core/desk-rules";

type Result = { ok: boolean; text: string };

export interface DeskActions {
  forget: (memoryId: string) => Promise<Result>;
  /** Keep and Discard on a waiting lesson (docs/learning.md, slice 2); null when the member isn't an approver. */
  keep: ((memoryId: string, where: KeepWhere) => Promise<Result>) | null;
  discard: ((memoryId: string) => Promise<Result>) | null;
  /** The member is the owner: Keep for a department, everyone or the Handbook is theirs. */
  owner: boolean;
  /** What its next work run is handed, read when the Desk opens (docs/learning.md). */
  since: () => Promise<DeskSince>;
  /** The owner's own line and words for where it left off; null when the member isn't the owner. */
  add: ((text: string) => Promise<Result>) | null;
  leftOff: ((text: string) => Promise<Result>) | null;
  /** Files (slice 2), owner only: an upload's two steps and Remove. */
  fileStart: ((name: string, bytes: number) => Promise<Result & { upload?: { id: string; name: string; url: string; type: string } }>) | null;
  fileDone: ((id: string, name: string) => Promise<Result>) | null;
  fileRemove: ((id: string) => Promise<Result>) | null;
  /** Good or Not this on a run of Past work (docs/learning.md, slice 1); null when the member isn't an approver. */
  rate: ((runId: string) => RateSave) | null;
}

const WHO_FILE = (f: DeskFile, name: string) => (f.who === "you" ? "You" : f.who === "agent" ? name : "Data");

const BOOKMARK = <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" aria-hidden="true"><path d="M6 3h12v18l-6-4-6 4z" /></svg>;

/** "Monday’s run", "Dec 1’s run": when the note was written, in the business's time zone. */
function writtenWhen(at: string, tz: string, now: number): string {
  const t = new Date(at).getTime();
  if (!Number.isFinite(t)) return "its last run";
  const day = (n: number) => new Intl.DateTimeFormat("en-CA", { timeZone: tz }).format(new Date(n));
  if (day(t) === day(now)) return "today’s run";
  const recent = now - t < 6 * 864e5;
  return `${new Intl.DateTimeFormat("en-US", recent ? { weekday: "long", timeZone: tz } : { month: "short", day: "numeric", timeZone: tz }).format(new Date(t))}’s run`;
}

/** "Monday", "Nov 18": when a file was added. */
function fileWhen(at: string, tz: string, now: number): string {
  const t = new Date(at);
  const day = (n: number) => new Intl.DateTimeFormat("en-CA", { timeZone: tz }).format(new Date(n));
  if (day(t.getTime()) === day(now)) return "today";
  return now - t.getTime() < 6 * 864e5 ? new Intl.DateTimeFormat("en-US", { weekday: "long", timeZone: tz }).format(t) : new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", timeZone: tz }).format(t);
}

/** Past work's left column: "Mon 7:02" this week, else "Dec 1". */
function pastWhen(at: string, tz: string, now: number): string {
  const t = new Date(at);
  if (now - t.getTime() < 6 * 864e5) {
    const wd = new Intl.DateTimeFormat("en-US", { weekday: "short", timeZone: tz }).format(t);
    const hm = new Intl.DateTimeFormat("en-US", { hour: "numeric", minute: "2-digit", hour12: true, timeZone: tz }).format(t).replace(/\s?[AP]M$/, "");
    return `${wd} ${hm}`;
  }
  return new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", timeZone: tz }).format(t);
}

export function Desk({ agentId, desk, name, deptName, rated, tz, now, act, busy, run, toSkill = null }: {
  agentId: string; desk: DeskView; name: string; deptName: string | null; rated: Record<string, Rated>; tz: string; now: number; act: DeskActions; busy: boolean;
  /** Runs an action through the page's one transition and toast. */
  run: (fn: () => Promise<Result>, key?: string) => void;
  /** Skills slice 2: a waiting lesson's "Add to a skill" (the agent's own skills; owner only). */
  toSkill?: { skills: { id: string; title: string }[]; add: (lessonId: string, skillId: string) => Promise<Result> } | null;
}) {
  const [editing, setEditing] = useState(false);
  const [left, setLeft] = useState(desk.leftOff?.text ?? "");
  const [adding, setAdding] = useState(false);
  const [line, setLine] = useState("");
  const pickRef = useRef<HTMLInputElement>(null);
  // the phone shows one part at a time, picked from chips, as in the mockup; a wider screen shows them all
  const [part, setPart] = useState<"lessons" | "notes" | "files">("lessons");
  const [sending, setSending] = useState(false);
  /** Adds a file: checked here first, then a signed address from the server, the file put straight to storage, then kept. */
  const upload = (file: File) => {
    if (!act.fileStart || !act.fileDone) return;
    if (!FILE_KINDS[extOf(file.name)]) { run(async () => ({ ok: false, text: `The desk holds ${Object.keys(FILE_KINDS).map((k) => `.${k}`).join(", ")} files.` })); return; }
    if (file.size > DESK_CAPS.fileBytes) { run(async () => ({ ok: false, text: `A desk file can be up to ${sizeWords(DESK_CAPS.fileBytes)} (this is ${sizeWords(file.size)}).` })); return; }
    setSending(true);
    run(async () => {
      try {
        const s = await act.fileStart!(file.name, file.size);
        if (!s.ok || !s.upload) return s;
        const put = await fetch(s.upload.url, { method: "PUT", body: file, headers: { "content-type": s.upload.type } });
        if (!put.ok) return { ok: false, text: "The file didn’t upload. Try again." };
        return await act.fileDone!(s.upload.id, s.upload.name);
      } finally { setSending(false); }
    }, "file");
  };
  // a fresh draw from the server (after a save) closes the editors
  const [drawn, setDrawn] = useState(desk);
  if (drawn !== desk) { setDrawn(desk); setEditing(false); setAdding(false); setLine(""); setLeft(desk.leftOff?.text ?? ""); }

  return (
    <div className="dk" role="tabpanel" id="panel-desk" aria-labelledby="tab-desk">
      <section className="dk-left" aria-label={`Where ${name} left off`}>
        <span className="dk-mark">{BOOKMARK}</span>
        <div className="dk-left-b">
          <span className="dk-left-h"><b>Where {name} left off</b>
            {desk.leftOff && <span>{desk.leftOff.who === "you" ? "Your words" : `Written at the end of ${writtenWhen(desk.leftOff.at, tz, now)}`} · read first on the next one</span>}</span>
          {editing && act.leftOff ? (
            <>
              <textarea className="dk-ta" aria-label={`Where ${name} left off`} value={left} maxLength={MAX_LEFT_OFF} rows={4} onChange={(e) => setLeft(e.target.value)} />
              <span className="dk-row">
                <span className="dk-sub">{left.trim().length.toLocaleString("en-US")} of {MAX_LEFT_OFF.toLocaleString("en-US")} characters</span>
                <button type="button" className="dk-btn" disabled={busy} onClick={() => { setEditing(false); setLeft(desk.leftOff?.text ?? ""); }}>Cancel</button>
                <button type="button" className="dk-btn dark" disabled={busy || !left.trim()} onClick={() => run(() => act.leftOff!(left), "left")}>{busy ? "Saving…" : "Save"}</button>
              </span>
            </>
          ) : desk.leftOff
            ? <p>{desk.leftOff.text}</p>
            : <p className="dk-sub">Nothing yet. At the end of each run {name} writes where it left off and what to do first next time.</p>}
        </div>
        {act.leftOff && !editing && <button type="button" className="dk-btn" onClick={() => setEditing(true)}>{desk.leftOff ? "Edit" : "Write it"}</button>}
      </section>

      <div className="dk-parts" role="tablist" aria-label="Desk parts">
        {([["lessons", `Lessons${desk.lessons?.waiting.length ? ` ${desk.lessons.waiting.length}` : ""}`], ["notes", "Notebook"], ["files", "Files"]] as const).map(([k, label]) => (
          <button key={k} type="button" role="tab" aria-selected={part === k} onClick={() => setPart(k)}>{label}</button>
        ))}
      </div>

      <div className="dk-grid" data-part={part}>
        <div className="dk-col">
        <Lessons lessons={desk.lessons} since={act.since} name={name} deptName={deptName} tz={tz} owner={act.owner} keep={act.keep} discard={act.discard} forget={act.keep ? act.forget : null} busy={busy} run={run} toSkill={toSkill} />
        <section className="dk-card dk-notes" aria-labelledby="dk-nb">
          <span className="dk-h"><h2 id="dk-nb">Notebook</h2><span className="dk-sub">{desk.agentCount} of {desk.cap} lines</span></span>
          {desk.lines.length === 0 && <span className="dk-line"><span className="dk-sub">Empty so far. {name} adds facts worth keeping as it works.</span></span>}
          {desk.lines.map((l) => (
            <span key={l.id} className="dk-line">
              <span className="t">{l.text}</span>
              <span className={`dk-tag ${l.who}`}>{l.tag}</span>
              <button type="button" className="dk-ghost" disabled={busy} aria-label={`Forget: ${l.text}`} onClick={() => run(() => act.forget(l.id))}>Forget</button>
            </span>
          ))}
          {adding && act.add && (
            <span className="dk-line add">
              <input aria-label="A line for the notebook" value={line} maxLength={280} autoFocus onChange={(e) => setLine(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter" && line.trim()) run(() => act.add!(line), "add"); }} />
              <button type="button" className="dk-btn" disabled={busy} onClick={() => { setAdding(false); setLine(""); }}>Cancel</button>
              <button type="button" className="dk-btn dark" disabled={busy || !line.trim()} onClick={() => run(() => act.add!(line), "add")}>Add</button>
            </span>
          )}
          <span className="dk-foot">{name} writes these as it works. Lines from the web or email stay marked as data.
            {act.add && !adding && <> <button type="button" className="dk-link" onClick={() => setAdding(true)}>+ Add a line</button></>}</span>
        </section>

        </div>

        <div className="dk-col">
        <section className="dk-card dk-files" aria-labelledby="dk-fl">
          <span className="dk-h"><h2 id="dk-fl">Files</h2>
            {act.fileStart && desk.files && <>
              <input ref={pickRef} type="file" hidden accept={Object.keys(FILE_KINDS).map((k) => `.${k}`).join(",")} onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; if (f) upload(f); }} />
              <button type="button" className="dk-btn" disabled={busy || sending} onClick={() => pickRef.current?.click()}>{sending ? "Adding…" : "+ Add a file"}</button>
            </>}</span>
          {desk.files === null && <span className="dk-sub">Files aren’t set up yet.</span>}
          {desk.files?.length === 0 && <span className="dk-line"><span className="dk-sub">No files yet. Add a price list or a plan for {name} to read, and it saves its own work here.</span></span>}
          {desk.files?.map((f) => (
            <span key={f.id} className="dk-file">
              <span className="dk-ext">{f.ext.toUpperCase()}</span>
              <span className="dk-fb"><a href={`/agents/${encodeURIComponent(agentId)}/desk/${f.id}`}>{f.name}</a><span className="dk-sub">{f.who === "you" ? "You added it" : `${name} saved it`} {fileWhen(f.at, tz, now)} · {sizeWords(f.bytes)}</span></span>
              <span className={`dk-tag ${f.who}`}>{WHO_FILE(f, name)}</span>
              {act.fileRemove && <button type="button" className="dk-ghost" disabled={busy} aria-label={`Remove ${f.name}`} onClick={() => run(() => act.fileRemove!(f.id))}>Remove</button>}
            </span>
          ))}
          {desk.files && <span className="dk-foot">{usedWords(desk.usedBytes)} · {name} reads these and saves its own work here.</span>}
        </section>

        <section className="dk-card dk-pw" aria-labelledby="dk-pw">
          <span className="dk-h"><h2 id="dk-pw">Past work</h2>{desk.past.length > 0 && act.rate && <span className="dk-sub">Rate any run with one tap</span>}</span>
          {desk.past.length === 0 && <span className="dk-sub">No finished runs yet.</span>}
          {desk.past.map((r) => (
            <div key={r.id} className="dk-past rt-host">
              <span className="dk-pw-w"><span className={r.status === "failed" ? "t bad" : "t"}>{r.line}</span><span className="dk-sub">{pastWhen(r.at, tz, now)} · <Link href={`/runs/${r.id}`}>Run ›</Link></span></span>
              <RateRow name={name} deptName={deptName} rated={rated[r.id] ?? null} save={act.rate ? act.rate(r.id) : null} />
            </div>
          ))}
        </section>
        </div>
      </div>
      <span className="dk-sub">Nothing on {name}’s desk can send, buy or change your store. Actions still go through Can do and your approval cards.</span>
    </div>
  );
}
