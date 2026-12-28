"use client";
// New job as a talk with OPERATOR (docs/job-maps.md, decided 2026-12-14), to the approved mockup: the start box (OPERATOR's
// opening line, three starting chips, the composer), "Or start from" three library jobs, the whole library or a blank map.
// Sending grows the box into a full chat: typing dots, OPERATOR's reply, the steps it put on the map as cards inside the
// chat one by one, its one question with answer chips, and a strip of step squares in the header. Open map (or a step's
// card) slides the editor in beside the chat; on a phone it takes the chat's place. Each send is one talkJob call, which
// answers with the turns and the map; the page is never refreshed. Save map saves the map as it stands, hand edits and all,
// through the same save as the editor. Slice 2 (decided 2026-12-14): closing the map puts what the owner changed by hand into
// the talk as notes written in code; the newest change card has Undo; pills over the map say how far it is, worked out in
// code; a library job opens with the map and OPERATOR's code-written opening, a blank map with the chat put away behind
// Talk to OPERATOR; on a phone, Talk and Map are two tabs. Picking a chat up again (decided 2026-12-14): the start box lists
// the chats never saved ("Pick up where you left off"); a saved job's chat says how many changes aren't saved, and its Save
// changes saves a new version of that job; the phone header's pill names the job.
import Link from "next/link";
import { useEffect, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { createPortal } from "react-dom";
import { bringBackJob, noteJobEdits, putBackJobStep, talkJob, saveJobMap, saveTalkJob, startJobRun, undoJobChange } from "@/dashboard/jobmapActions";
import { useSwipeDown } from "@/dashboard/components/sheetTouch";
import { setPhoneTitle } from "@/dashboard/phone-title-store";
import { JobEditor } from "@/dashboard/components/jobsClient";
import { Toast } from "@/dashboard/components/client";
import { ThinkingChip } from "@/dashboard/components/thinking";
import type { ActionResult } from "@/dashboard/actions";
import type { EditorMenu } from "@/dashboard/jobmaps";
import type { JobMap } from "@/core/jobmap-rules";
import { SAVED_LINE, readiness, stripOf, undoable, unsavedCount, type ChatTurn, type MergeOffer, type OpenChat } from "@/core/job-chat-rules";
import type { Who } from "@/core/overview-rules";

export interface Pick { id: string; title: string; blurb: string; department: string; squares: Who[] }
interface Talk { id: string; turns: ChatTurn[]; map: JobMap; left: string[] }
/** Merge jobs (decided 2026-12-27): another saved job being folded into this one, read on the server. */
export interface FoldInfo { id: string; title: string; squares: Who[] }
const FOLD_ICON = <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><path d="M6 3v6a6 6 0 0 0 6 6h6M14 11l4 4-4 4M6 21v-6" /></svg>;

/** Save changes with a job folded in: what the save does, and Also archive the other job (ticked, decided 2026-12-27). */
export function MergeSave({ job, fold, adds, busy, onSave, onClose }: { job: string; fold: FoldInfo; adds: string; busy: boolean; onSave: (archive: boolean) => void; onClose: () => void }) {
  const [archive, setArchive] = useState(true);
  const swipe = useSwipeDown<HTMLDivElement>({ onClose, media: "(max-width: 860px)" });
  return createPortal(
    <div className="modal-bg jc-merge-bg" onClick={() => onClose()}>
      <div ref={swipe} className="modal jc-merge" role="dialog" aria-modal="true" aria-label="Save changes" onClick={(e) => e.stopPropagation()} onKeyDown={(e) => { if (e.key === "Escape") onClose(); }}>
        <span className="jc-grab" aria-hidden="true" />
        <b className="jc-merge-h"><span className="jc-wide">Save changes to {job}?</span><span className="jc-narrow">Save changes?</span></b>
        {adds && <span className="jc-merge-p">{adds}</span>}
        <label className="jc-merge-tick">
          <input type="checkbox" checked={archive} onChange={(e) => setArchive(e.target.checked)} />
          <span><b>Also archive {fold.title}</b><span>It stops running and leaves Jobs. Its runs stay, and you can bring it back from this chat.</span></span>
        </label>
        <div className="jc-merge-b">
          <button type="button" className="jb-btn" onClick={() => onClose()} disabled={busy}>Cancel</button>
          <button type="button" className="jb-btn dark" onClick={() => onSave(archive)} disabled={busy}>{busy ? "Saving…" : archive ? "Save and archive" : "Save changes"}</button>
        </div>
      </div>
    </div>,
    document.body,
  );
}
/** A library job or a blank map, before the owner's first message: the map and OPERATOR's opening, saved with that message. */
export interface Seed { kind: "library" | "blank" | "job"; turns: ChatTurn[]; map: JobMap }
type Res = Awaited<ReturnType<typeof talkJob>>;
const failed = (e: unknown): Res => ({ ok: false, text: e instanceof Error ? e.message : String(e) });

const SEND = <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" aria-hidden="true"><path d="M5 12h14M13 6l6 6-6 6" /></svg>;
/** OPERATOR's avatar: its four squares, one per kind of doer. */
const Av = ({ big = false }: { big?: boolean }) => <span className={`jc-av${big ? " big" : ""}`} aria-hidden="true"><i className="w-ai" /><i className="jc-on" /><i className="w-you" /><i className="w-check" /></span>;
/** How many step squares the phone strip shows before "+N". */
const STRIP_MAX = 5;
const delay = (i: number, base = 0) => ({ animationDelay: `${base + i * 0.14}s` });

function Composer({ value, set, send, busy, max, rows, label, placeholder }: { value: string; set: (v: string) => void; send: () => void; busy: boolean; max: number; rows: number; label: string; placeholder: string }) {
  // the thinking model under the box (decided 2026-12-21, docs/thinking-model.md): what answers here and a reply's cost
  return (
    <div className="jc-boxw">
    <form className="jc-box" onSubmit={(e) => { e.preventDefault(); send(); }}>
      <label className="jc-in"><span className="jc-sr">{label}</span>
        <textarea rows={rows} maxLength={max} value={value} placeholder={placeholder} onChange={(e) => set(e.target.value)}
          onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); send(); } }} />
      </label>
      <button type="submit" className="jb-btn dark jc-send" aria-label="Send" disabled={busy}>{SEND}</button>
    </form>
    <ThinkingChip where="box" />
    </div>
  );
}

/** "Pick up where you left off": chats never saved, newest first; 3 on a wide screen and 2 on a phone until See all. */
function OpenChats({ chats }: { chats: readonly OpenChat[] }) {
  const [all, setAll] = useState(false);
  if (!chats.length) return null;
  const shown = all ? chats : chats.slice(0, 3);
  return (
    <div className={`jc-resume${all ? " all" : ""}`}>
      <div className="jc-or"><span className="jb-lab">Pick up where you left off</span><i /></div>
      {shown.map((c) => (
        <Link key={c.id} href={`/jobs/new?draft=${c.id}`} className="jc-row">
          {c.squares.length ? <span className="jc-rsqs" role="img" aria-label={`${c.squares.length} steps`}>{c.squares.map((w, i) => <i key={i} className={`lb-sq w-${w}`} />)}</span> : <span className="jc-rsq0" aria-label="No steps yet" role="img" />}
          <span className="jc-rt"><b>{c.title}</b><span>{c.messages} {c.messages === 1 ? "message" : "messages"} · {c.when} · {c.last}</span></span>
          <span className="jc-cont">Continue ›</span>
        </Link>
      ))}
      {!all && chats.length > 2 && <button type="button" className={`jc-seeall${chats.length > 3 ? "" : " phone"}`} onClick={() => setAll(true)}>See all {chats.length} chats</button>}
    </div>
  );
}

export function JobChat({ draft, seed, job, startLive, picks, total, chats = [], chips, menu, caps, say, fold }: { draft: Talk | null; seed?: Seed; job?: { id: string; title: string }; startLive?: JobMap; picks: Pick[]; total: number; chats?: readonly OpenChat[]; chips: readonly string[]; menu: EditorMenu; caps: { usd: number; chars: number };
  /** words to start the box with, unsent (a department report's suggestion, department reports slice 1) */ say?: string;
  /** merge jobs (decided 2026-12-27): another saved job to fold into this one */ fold?: FoldInfo }) {
  const router = useRouter();
  // a saved job's chat opens with a marker of when it was made; it stays on top whatever the talk brings back
  const made = draft?.turns[0]?.id === "made" ? draft.turns[0] : null;
  const [talk, setTalk] = useState<Talk | null>(draft ? (made ? { ...draft, turns: draft.turns.slice(1) } : draft) : seed ? { id: "", turns: seed.turns, map: seed.map, left: [] } : null);
  const [chatOn, setChatOn] = useState(seed?.kind !== "blank");
  const [words, setWords] = useState(say ?? "");
  const [waiting, setWaiting] = useState<string | null>(null);
  const [slow, setSlow] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [mapOn, setMapOn] = useState(!!seed && seed.kind !== "job");
  const [mounted, setMounted] = useState(!!seed && seed.kind !== "job");
  const [focus, setFocus] = useState<{ key: string; at: number } | null>(null);
  const [toast, setToast] = useState<ActionResult | null>(null);
  const [saving, startSave] = useTransition();
  // merge jobs: the job being folded in, until a save archives it; Save changes then asks about archiving it first
  const [folding, setFolding] = useState<FoldInfo | null>(job && fold ? fold : null);
  const [asking, setAsking] = useState(false);
  // the map as the owner left it in the editor, once it has been opened: the next message and Save map use it
  // a saved job's chat starts with the job as saved now, so the first message tells OPERATOR about edits made since
  const live = useRef<unknown>(startLive ?? null);
  const keepLive = (m: unknown) => { live.current = m; };
  const feed = useRef<HTMLDivElement>(null);
  const build = talk !== null || waiting !== null;
  const turns = talk?.turns ?? [];
  const map = talk?.map ?? null;
  const last = turns[turns.length - 1];
  const lastOp = [...turns].reverse().find((t) => t.role === "operator");
  const fresh = Object.fromEntries((last?.role === "operator" ? last.change?.items ?? [] : []).flatMap((c) => (c.tag ? [[c.key, c.tag]] : [])));
  const version = turns.filter((t) => t.role === "operator").length;

  // the newest line in view whenever the talk grows
  useEffect(() => { const f = feed.current; if (f) f.scrollTo({ top: f.scrollHeight, behavior: "smooth" }); }, [turns.length, waiting, slow, err]);
  // the phone header's pill names a saved job and how many changes wait for Save changes
  const unsaved = job ? unsavedCount(turns) : 0;
  const status = job ? `Saved job · ${unsaved ? `${unsaved} ${unsaved === 1 ? "change" : "changes"} not saved` : "no changes yet"}` : "Draft · not saved";
  const pillTitle = job ? talk?.map.title || job.title : null;
  useEffect(() => {
    if (!pillTitle) return;
    setPhoneTitle({ title: pillTitle, sub: status });
    return () => setPhoneTitle(null);
  }, [pillTitle, status]);
  // "Building steps…" once a reply takes a moment
  useEffect(() => {
    if (waiting === null) return;
    const h = setTimeout(() => setSlow(true), 1400);
    return () => { clearTimeout(h); setSlow(false); };
  }, [waiting]);

  const send = async (text: string, into: FoldInfo | null = folding) => {
    const t = text.trim();
    if (waiting !== null || !t) return;
    setErr(null); setWords(""); setWaiting(t);
    const first = !talk?.id;
    const r = await talkJob(talk?.id || null, t, live.current ?? undefined, first ? seed?.kind : undefined, first && seed?.kind === "job" ? job?.id : undefined, into?.id).catch(failed);
    setWaiting(null);
    // the job being merged in left the list: carry on without it, with the owner's words back in the box
    if (r.gone) { setFolding(null); if (into === folding) setWords(t); }
    if (r.id && r.turns) {
      setTalk({ id: r.id, turns: r.turns, map: r.map ?? talk?.map ?? { title: "", why: "", budgetUsd: 1, steps: [] }, left: r.left ?? talk?.left ?? [] });
      // the address names the draft, so a reload or Back finds the talk; the page itself isn't drawn again
      if (first) window.history.replaceState(null, "", `/jobs/new?draft=${r.id}${folding ? `&fold=${folding.id}` : ""}`);
    }
    if (r.ok) live.current = null; else setErr(r.text);
  };
  // Merge it in (merge jobs slice 2, decided 2026-12-27): the owner's tap folds the job the card names into this one, the
  // same as a report's merge; the address keeps it, so a reload still merges
  const mergeIn = (o: MergeOffer) => {
    if (!talk?.id || waiting !== null || folding) return;
    const into = { id: o.id, title: o.title, squares: o.squares };
    setFolding(into);
    window.history.replaceState(null, "", `/jobs/new?draft=${talk.id}&fold=${o.id}`);
    void send(`Merge ${o.title} into this job`, into);
  };
  const retry = async () => {
    if (!talk || waiting !== null) return;
    setErr(null); setWaiting("");
    const r = await talkJob(talk.id, "", live.current ?? undefined, undefined, undefined, folding?.id).catch(failed);
    setWaiting(null);
    if (r.gone) setFolding(null);
    if (r.ok && r.turns && r.map) { live.current = null; setTalk({ id: talk.id, turns: r.turns, map: r.map, left: r.left ?? [] }); } else setErr(r.text);
  };
  const openAt = (key: string | null) => { setMounted(true); setMapOn(true); setFocus(key ? { key, at: Date.now() } : null); };
  // closing the map tells the talk what the owner changed by hand, as notes code writes; no model call
  const closeMap = async () => {
    setMapOn(false); setChatOn(true);
    if (!talk?.id || !mounted || !live.current || waiting !== null) return;
    const r = await noteJobEdits(talk.id, live.current).catch(failed);
    if (r.ok && r.turns && r.map) { live.current = null; setTalk({ id: talk.id, turns: r.turns, map: r.map, left: r.left ?? talk.left }); }
  };
  const undo = async (turnId: string) => {
    if (!talk?.id || waiting !== null) return;
    setErr(null);
    const r = await undoJobChange(talk.id, turnId).catch(failed);
    if (r.ok && r.turns && r.map) { live.current = null; setTalk({ id: talk.id, turns: r.turns, map: r.map, left: r.left ?? talk.left }); } else setErr(r.text);
  };
  const back = async (turnId: string, key: string) => {
    if (!talk?.id || waiting !== null) return;
    setErr(null);
    const r = await putBackJobStep(talk.id, turnId, key).catch(failed);
    if (r.ok && r.turns && r.map) { live.current = null; setTalk({ id: talk.id, turns: r.turns, map: r.map, left: r.left ?? talk.left }); } else setErr(r.text);
  };
  // Bring it back (merge jobs): the job this chat's save archived goes back on the list
  const restore = async (turnId: string) => {
    if (!talk?.id || waiting !== null) return;
    setErr(null);
    const r = await bringBackJob(talk.id, turnId).catch(failed);
    if (r.ok && r.turns) setTalk({ id: talk.id, turns: r.turns, map: talk.map, left: talk.left }); else setErr(r.text);
    setToast({ ok: r.ok, text: r.ok ? "Brought back." : r.text });
  };
  // Save map saves the map as it stands; Practice run is the owner's tap on both: it saves the map, then starts a practice
  // run of it, which delivers nothing
  const save = (practice = false, archive = false) => startSave(async () => {
    const m = live.current ?? map;
    if (!m) return;
    const oops = (e: unknown) => ({ ok: false, text: e instanceof Error ? e.message : String(e) } as ActionResult & { href?: string; archived?: string; turns?: ChatTurn[] });
    // a chat is marked saved (and a saved job's chat saves that job); before the first message, the plain save
    const r = await (talk?.id ? saveTalkJob(talk.id, m, archive && folding ? folding.id : undefined) : saveJobMap(job?.id ?? null, m)).catch(oops);
    const id = r.ok && "href" in r && r.href ? r.href.split("/").pop() ?? "" : "";
    setAsking(false);
    // a merge saved with its archive stays in the chat, where the save's note offers Bring it back
    if (r.ok && "archived" in r && r.archived && talk?.id && !practice) {
      live.current = null; setFolding(null); setToast(r);
      const saved = "turns" in r && r.turns?.length ? r.turns : null;
      if (saved) setTalk({ id: talk.id, turns: saved, map: m as JobMap, left: [] });
      return;
    }
    if (!practice || !id) { setToast(r); if (id) router.push(`/jobs/${id}`); return; }
    const p = await startJobRun(id, true).catch(oops);
    setToast(p.ok ? { ok: true, text: "Saved the map and started a practice run. Nothing is sent." } : p);
    router.push(p.ok && "href" in p && p.href ? p.href : `/jobs/${id}`);
  });

  if (!build) {
    const first = <Composer value={words} set={setWords} send={() => void send(words)} busy={false} max={caps.chars} rows={2} label="Describe the job" placeholder="Every Monday I look at last week’s orders, see what’s running low…" />;
    return (
      <div className="dp jb jc start">
        <div className="jc-sscroll">
          <nav aria-label="Breadcrumb" className="jb-crumb"><Link href="/">Overview</Link> / New job</nav>
          <div className="jb-head"><div className="jb-title"><h1>New job</h1></div></div>
          <div className="jc-col">
            <section className="jb-glass jc-start" aria-label="Tell OPERATOR about the job">
              <div className="jc-who"><Av big /><div className="jc-bub"><span className="jc-wide">What job do you want off your plate? Tell me how you do it today, step by step. I’ll build the steps while we talk, and you can change any of them yourself.</span><span className="jc-narrow">What job do you want off your plate? Tell me how you do it today. I’ll build the steps while we talk.</span></div></div>
              <div className="jc-chips start">{chips.map((c) => <button key={c} type="button" className="jc-chip" onClick={() => void send(c)}>{c}</button>)}</div>
              <div className="jc-wide">{first}</div>
              <span className="jb-sub jc-wide">Each reply is one model call on your key, at most ${caps.usd.toFixed(2)}. Nothing runs and no step gets a tool until you Save map.</span>
              {err && <span className="jc-err" role="alert">{err}</span>}
            </section>
            <OpenChats chats={chats} />
            <div className="jc-or"><span className="jb-lab">Or start from</span><i /></div>
            {picks.length > 0 && (
              <div className="jc-picks">
                {picks.map((p) => (
                  <Link key={p.id} href={`/jobs/library/${p.id}`} className="jb-glass jc-pick">
                    <span className="jb-lab jc-wide">{p.department}</span>
                    <b>{p.title}</b>
                    <span className="jb-sub">{p.blurb}</span>
                    <span className="lb-sqs" role="img" aria-label={`${p.squares.length} steps`}>{p.squares.map((w, i) => <i key={i} className={`lb-sq w-${w}`} />)}</span>
                  </Link>
                ))}
              </div>
            )}
            <div className="jc-ends">
              <Link href="/jobs/library" className="jc-end"><span className="jc-wide">See the whole library · {total} {total === 1 ? "job" : "jobs"}</span><span className="jc-narrow">Library · {total}</span></Link>
              <Link href="/jobs/new?blank=1" className="jc-end dash"><span className="jc-wide">+ Blank map, I’ll build it myself</span><span className="jc-narrow">+ Blank map</span></Link>
            </div>
          </div>
        </div>
        <div className="jc-pfoot"><Composer value={words} set={setWords} send={() => void send(words)} busy={false} max={caps.chars} rows={1} label="Describe the job" placeholder="Tell OPERATOR about the job…" /></div>
      </div>
    );
  }

  const strip = map ? stripOf(map) : [];
  const title = map?.title || "New job";
  const canUndo = talk?.id ? undoable(turns)?.id ?? null : null;
  // jobs this chat's saves archived and haven't been brought back: their cards no longer offer a merge
  const gone = new Set(turns.flatMap((t) => (t.change?.archived && !t.change.archived.back ? [t.change.archived.id] : [])));
  const pills = map ? readiness(map) : [];
  const changed = Object.keys(fresh).length;
  const saveWord = job ? "Save changes" : "Save map";
  // what a merge's save adds and updates, from the newest change card, in code's words
  const lastChange = [...turns].reverse().find((t) => t.role === "operator" && t.change && !t.change.undone)?.change ?? null;
  const fromItems = lastChange?.items.filter((c) => c.from) ?? [], updItems = lastChange?.items.filter((c) => !c.from && c.tag) ?? [];
  const mergeAdds = [fromItems.length ? `Adds ${fromItems.map((c) => c.title).join(", ")} (from ${folding?.title ?? "the other job"})` : "", updItems.length ? `updates ${updItems.map((c) => c.title).join(", ")}` : ""].filter(Boolean).join(" and ").replace(/^u/, "U") + (fromItems.length || updItems.length ? "." : "");
  const stripLine = !strip.length ? (waiting !== null ? "Mapping as you talk…" : "No steps yet") : changed ? `${changed} just changed` : `${strip.length} ${strip.length === 1 ? "step" : "steps"}`;
  return (
    <div className={`dp jb jc build${mapOn ? " map-on" : ""}${chatOn ? "" : " chat-off"}`}>
      <div className="jc-top">
        <div className="jb-title"><nav aria-label="Breadcrumb" className="jb-crumb"><Link href="/">Overview</Link> / {job ? <><Link href={`/jobs/${job.id}`}>{job.title}</Link> / Talk</> : <Link href="/jobs/new">New job</Link>}</nav><h1>{title}</h1></div>
        <span className="jb-sub">{status}</span>
        <button type="button" className="jb-btn" onClick={() => save(true)} disabled={saving || (!strip.length && !mounted)}>Practice run</button>
        <button type="button" className="jb-btn dark" onClick={() => (folding && talk?.id ? setAsking(true) : save())} disabled={saving || (!strip.length && !mounted)}>{saving ? "Saving…" : saveWord}</button>
      </div>
      <div className="jc-tabs" role="tablist" aria-label="Talk or map">
        <span className="jc-tabpill" aria-hidden="true" style={{ transform: `translateX(${mapOn ? "100%" : "0%"})` }} />
        <button type="button" role="tab" aria-selected={!mapOn} className={mapOn ? "" : "on"} onClick={() => void closeMap()}>Talk</button>
        <button type="button" role="tab" aria-selected={mapOn} className={mapOn ? "on" : ""} onClick={() => openAt(null)}>Map · {strip.length}</button>
      </div>
      {!mapOn && chatOn && (
        <button type="button" className="jc-stripbtn" onClick={() => openAt(null)} aria-label="Open the map">
          {!strip.length && waiting !== null && [0, 1, 2].map((i) => <i key={i} className="jc-sq jc-shim" style={{ animationDelay: `${i * 0.2}s` }} />)}
          {/* a phone row holds STRIP_MAX squares; the rest are a count, so the line always fits */}
          {strip.slice(0, STRIP_MAX).map((w, i) => <i key={`${version}-${i}`} className={`jc-sq jc-pop w-${w}`} style={delay(i, 0.3)} />)}
          {strip.length > STRIP_MAX && <b className="jc-sqmore jc-pop" style={delay(STRIP_MAX, 0.3)}>+{strip.length - STRIP_MAX}</b>}
          <span>{stripLine}</span><span aria-hidden="true">›</span>
        </button>
      )}
      <div className="jc-panes">
        {chatOn && <section className="jb-glass jc-chat" aria-label="Talk to OPERATOR">
          <div className="jc-head">
            <Av />
            <div className="jc-ht"><b>{map?.title || "Talking it through"}</b><span>{strip.length ? `${strip.length} ${strip.length === 1 ? "step" : "steps"}${job ? "" : " so far"}` : "Steps show up here as we talk"}</span></div>
            <div className="jc-strip" aria-label="Steps so far">
              {!strip.length && waiting !== null && [0, 1, 2].map((i) => <i key={i} className="jc-sq jc-shim" style={{ animationDelay: `${i * 0.2}s` }} />)}
              {strip.map((w, i) => <i key={`${version}-${i}`} className={`jc-sq jc-pop w-${w}`} style={delay(i, 0.3)} />)}
            </div>
            <button type="button" className="jb-btn jc-mapbtn" onClick={() => (mapOn ? void closeMap() : openAt(null))} disabled={!strip.length && !mapOn}>{mapOn ? "Close map" : "Open map"}</button>
          </div>
          {folding && (
            <div className="jc-fold">
              {FOLD_ICON}
              <span className="jc-fold-t"><b>Merging in {folding.title}</b><span>OPERATOR sees its {folding.squares.length} {folding.squares.length === 1 ? "step" : "steps"}. It stays as it is until you save.</span></span>
              <span className="jc-fold-sqs" role="img" aria-label={`${folding.squares.length} steps`}>{folding.squares.map((w, i) => <i key={i} className={`lb-sq w-${w}`} />)}</span>
            </div>
          )}
          <div className="jc-feed" ref={feed} aria-live="polite">
            {made && <div className="jc-note">{made.text}</div>}
            {turns.map((t, ti) => {
              if (t.role === "owner") return <div key={t.id} className="jc-bub me jc-rise">{t.text}</div>;
              if (t.role === "note") {
                const was = t.change?.archived;
                const note = <div key={t.id} className={`jc-note jc-rise${t.text.startsWith(SAVED_LINE) ? " saved" : ""}`}>{t.text}</div>;
                if (!was) return note;
                return [note, <div key={`${t.id}-a`} className="jc-note jc-rise jc-arch">{was.back ? `You brought back ${was.title}` : <>You archived {was.title}<button type="button" className="jb-btn" onClick={() => void restore(t.id)} disabled={waiting !== null}>Bring it back</button></>}</div>];
              }
              const newest = t === last;
              return (
                <div key={t.id} className="jc-op">
                  <div className="jc-who jc-rise"><Av /><div className="jc-bub">{t.text}</div></div>
                  {t.change && (
                    <div className={`jc-card jc-rise${t.change.undone ? " undone" : ""}`} style={newest ? delay(0, 0.25) : undefined}>
                      <span className="jb-lab">{t.change.head}</span>
                      {t.change.items.map((c, i) => (
                        <div key={c.key} className={newest ? "jc-rise" : ""} style={newest ? delay(i, 0.45) : undefined}>
                          {i > 0 && <span className="jc-joint" aria-hidden="true" />}
                          <button type="button" className="jc-step" onClick={() => openAt(c.key)}>
                            <span className={`jc-n w-${c.who}${newest ? " jc-pop" : ""}`} style={newest ? delay(i, 0.5) : undefined}>{c.n}</span>
                            <span className="jc-st"><b>{c.title}</b><span>{c.sub}</span></span>
                            {(c.tag || c.from) && <span className="jc-tags">{c.tag && <span className="jc-tag">{c.tag}</span>}{c.from && <span className="jc-tag from">From {c.from}</span>}</span>}
                            <span className="jc-edit" aria-hidden="true">Edit</span>
                          </button>
                        </div>
                      ))}
                      {t.change.removed.length > 0 && (t.change.removedKeys?.length === t.change.removed.length && !t.change.undone ? (
                        <div className="jc-off">
                          <span className="jc-off-h">Taken off</span>
                          {t.change.removed.map((title, i) => {
                            const key = t.change!.removedKeys![i], isBack = t.change!.back?.includes(key);
                            return <div key={key} className="jc-off-row"><span className={isBack ? "" : "gone"}>{title}</span>{isBack ? <span className="jc-off-ok">Put back</span> : <button type="button" className="jb-btn" onClick={() => void back(t.id, key)} disabled={waiting !== null}>Put back</button>}</div>;
                          })}
                        </div>
                      ) : <span className="jb-sub">Taken off: {t.change.removed.join(", ")}</span>)}
                      {t.change.undone ? <span className="jb-sub">Undone</span> : t.id === canUndo && <div className="jc-undo"><button type="button" className="jb-btn" onClick={() => void undo(t.id)} disabled={waiting !== null}>Undo</button></div>}
                    </div>
                  )}
                  {t.offer && job && (
                    <div className="jc-offer jc-rise" style={newest ? delay(0, 0.25) : undefined}>
                      <span className="jc-fold-sqs" role="img" aria-label={`${t.offer.squares.length} steps`}>{t.offer.squares.slice(0, 8).map((w, i) => <i key={i} className={`lb-sq w-${w}`} />)}</span>
                      <span className="jc-fold-t"><b>{t.offer.title}</b><span>{t.offer.line}</span></span>
                      {folding?.id === t.offer.id ? <span className="jc-offer-s">Merging in</span> : gone.has(t.offer.id) ? <span className="jc-offer-s">Archived</span>
                        : !folding && <button type="button" className="jb-btn dark" onClick={() => mergeIn(t.offer!)} disabled={waiting !== null}>Merge it in</button>}
                    </div>
                  )}
                  {t.ask && <div className="jc-who jc-rise" style={newest ? delay(t.change?.items.length ?? 0, 0.5) : undefined}><span className="jc-av-gap" /><div className="jc-bub ask">{t.ask}</div></div>}
                  {t === lastOp && newest && waiting === null && t.chips.length > 0 && (
                    <div className="jc-chips">{t.chips.map((c, i) => <button key={c} type="button" className="jc-chip jc-pop" style={delay(i, 0.7 + (t.change?.items.length ?? 0) * 0.14)} onClick={() => void send(c)}>{c}</button>)}</div>
                  )}
                  {ti === turns.length - 1 && t.role === "operator" && talk && talk.left.length > 0 && t.change && (
                    <details className="jc-left"><summary>Left out of the draft · {talk.left.length}</summary>{talk.left.map((l, i) => <span key={i}>{l}</span>)}</details>
                  )}
                </div>
              );
            })}
            {waiting && <div className="jc-bub me jc-rise">{waiting}</div>}
            {waiting !== null && <div className="jc-who jc-rise"><Av /><div className="jc-bub jc-dots" aria-label="OPERATOR is writing"><i /><i /><i /></div><span className="jb-sub">{slow ? "Building steps…" : "Thinking…"}</span></div>}
            {err && <div className="jc-err" role="alert"><span>{err}</span>{talk && last?.role === "owner" && <button type="button" className="jb-btn" onClick={() => void retry()}>Try again</button>}</div>}
          </div>
          <div className="jc-foot">
            <Composer value={words} set={setWords} send={() => void send(words)} busy={waiting !== null} max={caps.chars} rows={1} label="Your answer" placeholder={lastOp?.ask ? "Answer, or say what to change…" : job ? "Tell me what to change…" : "Tell me more about the job…"} />
            <span className="jb-sub jc-wide">Each reply at most ${caps.usd.toFixed(2)} on your key. Nothing {job ? "changes" : "runs"} until you {saveWord}.</span>
          </div>
        </section>}
        {mounted && talk && (
          <section className="jb-glass jc-map" aria-label="The job map" hidden={!mapOn}>
            <div className="jc-mhead"><b>The map</b>
              <span className="jc-pills">{pills.map((p) => <span key={p.label} className={`jc-pill${p.ok ? " ok" : ""}`}><b aria-hidden="true">{p.ok ? "✓" : "○"}</b>{p.label}</span>)}</span>
            </div>
            <span className="jb-sub jc-wide">Change anything by hand. OPERATOR sees what you changed when you go back to the talk.</span>
            <JobEditor key={version} id={null} title={talk.map.title} why={talk.map.why} department={talk.map.department} budget={talk.map.budgetUsd} steps={talk.map.steps} start={talk.map.start} menu={menu} embed={{ onMap: keepLive, fresh, focus }} />
          </section>
        )}
      </div>
      {mapOn && <div className="jc-savebar"><button type="button" className="jb-btn tall" onClick={() => save(true)} disabled={saving}>Practice run</button><button type="button" className="jb-btn dark" onClick={() => (folding && talk?.id ? setAsking(true) : save())} disabled={saving}>{saving ? "Saving…" : saveWord}</button></div>}
      {asking && folding && job && <MergeSave job={job.title} fold={folding} adds={mergeAdds} busy={saving} onSave={(a) => save(false, a)} onClose={() => setAsking(false)} />}
      {!chatOn && <button type="button" className="jb-btn dark jc-talk jc-pop" onClick={() => setChatOn(true)}>Talk to OPERATOR</button>}
      <Toast t={toast} onDone={() => setToast(null)} />
    </div>
  );
}
