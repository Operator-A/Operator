"use client";
// The Packs page and a pack's page (packs slice 4; "Pages instead of drawers" slice 5), to the approved mockups. Search
// and filters run in the browser on the cards the server already worked out (core/pack-market-rules.ts), so a
// keystroke never waits on a request. Adding a pack, filling a seat and checking a file are owner-only server actions
// (dashboard/packActions.ts).
import type { Marks } from "@/dashboard/marks";
import { Mark } from "./mark";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState, useTransition } from "react";
import { costWords, fillSeatHref, matchCards, noMatchWords, packHref, packsHead, type FillingSeat, type MarketCard, type MarketFilter } from "@/core/pack-market-view";
import type { PackPreview } from "@/core/pack-export-rules";
import { agentHref } from "@/dashboard/agent-page-rules";
import { Lines, PackHolds } from "./packFiles";
import { matchShelf, type Shelf } from "@/core/add-task-rules";
import { TaskShelf } from "./taskShelf";

type Act = (id: string) => Promise<{ ok: boolean; text: string; href?: string }>;

// the mockup's order, Departments, Agents, Tasks, after All
const KINDS: { id: MarketFilter["kind"]; label: string }[] = [{ id: "all", label: "All" }, { id: "department", label: "Departments" }, { id: "agent", label: "Agents" }, { id: "task", label: "Tasks" }];
const FROM: { id: Exclude<MarketFilter["from"], "all">; label: string }[] = [{ id: "builtin", label: "Built in" }, { id: "community", label: "Community" }, { id: "yours", label: "Yours" }];

export const PackIcon = ({ letter, hue, big }: { letter: string; hue: string; big?: boolean }) => (
  <span className={`pk-ci${big ? " pm-big" : ""}`} style={{ background: `color-mix(in srgb, ${hue} 32%, var(--card))` }}>{letter}</span>
);

type Upload = (text: string, save: boolean) => Promise<{ ok: true; id: string; name: string; holds: string[]; preview: PackPreview; text: string } | { ok: false; problems: string[]; text: string }>;
type Check = Awaited<ReturnType<Upload>>;

/**
 * The Packs page ("Pages instead of drawers" slice 5, approved mockup): the title follows the kind showing, with the
 * kind tabs beside it; search and the From and Works with filters; then the grid. Departments starts with the chief
 * of staff's card; the owner's grid ends with Add from a file. Filling a seat (`seat`) shows only the agent packs that
 * fit it, under a strip naming the seat. Tasks shows the task list (task-first onboarding slice 5).
 */
export function PackMarket({ cards, chips, start, averyHref, down, tasks, marks = {}, owner, upload, seat, fits }: { cards: MarketCard[]; chips: { id: string; name: string; connected: boolean }[]; start: MarketFilter; averyHref: string; down?: boolean;
  /** Each tool tile's mark by tile id, from the server (connection icons slice 3). */
  marks?: Marks; tasks: { shelf: Shelf; owner: boolean; pick: Act; ask: Act };
  owner: boolean; upload: Upload;
  /** The open seat being filled, its Cancel address, and the agent packs that fit it. */
  seat?: (FillingSeat & { back: string }) | null; fits?: string[] }) {
  const [f, setF] = useState<MarketFilter>(seat ? { ...start, kind: "agent" } : start);
  const fit = useMemo(() => (seat ? new Set(fits ?? []) : null), [seat, fits]);
  const shown = useMemo(() => matchCards(cards, f).filter((c) => !fit || fit.has(c.id)), [cards, f, fit]);
  const shelf = useMemo(() => (f.kind === "task" ? matchShelf(tasks.shelf, f.q) : null), [tasks.shelf, f]);
  const tileName = chips.find((c) => c.id === f.tile)?.name ?? null;
  const head = packsHead(f.kind, seat?.title);
  const cos = f.kind === "department" && !seat;
  const file = owner && !seat;
  const all = f.kind === "all";
  return (
    <>
      <div className="pa-h">
        <div className="pa-ht"><span className="pm-crumb">Company › Packs</span><h1 className="h1">{head.title}</h1><span className="muted">{head.sub}</span></div>
        {!seat && <div className="pa-tabs" role="tablist" aria-label="Kind">
          {KINDS.map((k) => <button key={k.id} type="button" role="tab" aria-selected={f.kind === k.id} onClick={() => setF({ ...f, kind: k.id })}>{k.label}</button>)}
        </div>}
      </div>
      {seat && (
        <div className="pa-seat" role="note">
          <span className="pa-seat-i" aria-hidden="true">{seat.title.slice(0, 1).toUpperCase()}</span>
          <div><b>{seat.title}</b><span>{seat.dept}{seat.head ? `, reports to ${seat.head}` : ""}. An open seat: pick an agent pack to fill it.</span></div>
          <Link href={seat.back} className="dp-btn">Cancel</Link>
        </div>
      )}
      <label className="pm-search"><span aria-hidden="true">⌕</span><input id="pm-q" type="search" placeholder={shelf ? "Search tasks" : "Search packs"} value={f.q} onChange={(e) => setF({ ...f, q: e.target.value })} aria-label={shelf ? "Search tasks" : "Search packs"} /></label>
      {!shelf && !seat && <div className="pm-filters">
        <span className="pm-flab">From</span>
        {FROM.map((x) => <button key={x.id} type="button" className="pm-chip" aria-pressed={f.from === x.id} onClick={() => setF({ ...f, from: f.from === x.id ? "all" : x.id })}>{x.label}</button>)}
        {chips.length > 0 && <span className="pm-flab">Works with</span>}
        {chips.map((c) => (
          <button key={c.id} type="button" className="pm-chip" aria-pressed={f.tile === c.id} onClick={() => setF({ ...f, tile: f.tile === c.id ? null : c.id })} title={c.connected ? "Connected" : "Not connected"}>
            <span className={`pk-dot ${c.connected ? "ok" : "warn"}`} />{marks[c.id] && <Mark m={marks[c.id]} size="s" />}{c.name}
          </button>
        ))}
      </div>}
      {shelf ? (shelf.groups.length || shelf.soon.length ? <TaskShelf shelf={shelf} owner={tasks.owner} pick={tasks.pick} ask={tasks.ask} /> : (
        <div className="pm-empty"><b>No task matches “{f.q}”.</b><span className="pm-row"><button type="button" className="dp-btn" onClick={() => setF({ ...f, q: "" })}>Clear search</button></span></div>
      )) : <>
      {down && <div className="pk-box" role="status">Community packs couldn’t be read from GitHub just now, so only built-in packs and yours show. They’re tried again in a few minutes.</div>}
      {!shown.length && (seat ? (
        <div className="pm-empty">
          <b>{f.q.trim() ? `No agent pack that fits ${seat.title} matches “${f.q.trim().slice(0, 60)}”.` : `No agent pack fits ${seat.title} yet.`}</b>
          <span>Ask {seat.head ?? "the head"} to hire for it instead.</span>
        </div>
      ) : (
        <div className="pm-empty">
          <b>{noMatchWords(f, tileName)}</b>
          <span>Try All, or have your chief of staff design one with you.</span>
          <span className="pm-row">
            <button type="button" className="dp-btn" onClick={() => setF({ q: "", kind: "all", tile: null, from: "all" })}>Clear filters</button>
            {!cos && <Link href={averyHref} className="dp-btn dark">Design one with your chief of staff</Link>}
          </span>
        </div>
      ))}
      {(cos || shown.length > 0 || file) && (
        <div className="pa-grid">
          {cos && (
            <Link href={averyHref} className="pa-cos">
              <span className="pa-blob" aria-hidden="true" />
              <span className="pa-eyebrow">Made for you</span>
              <b>Design one with your chief of staff</b>
              <span className="pa-cos-p">Tell your chief of staff what the department should take off your plate. They draft the seats and agents, and nothing goes on duty until you say so.</span>
              <span className="pa-go">Start a conversation</span>
            </Link>
          )}
          {shown.map((c) => {
            const used = c.tiles.filter((t) => marks[t]);
            return (
              <Link key={c.id} href={seat ? fillSeatHref(seat.id, c.id) : packHref(c.id)} className="pa-card">
                {used.length > 0 && <div className="pm-uses pa-marks" aria-label={`Uses ${used.map((t) => chips.find((x) => x.id === t)?.name ?? t).join(", ")}`}>{used.map((t) => <span key={t} className="pm-use" title={chips.find((x) => x.id === t)?.name}><Mark m={marks[t]} size="m" /></span>)}</div>}
                <b className="pa-name">{c.name}</b>
                <span className="pa-about">{c.about}</span>
                {seat && c.can.length > 0 && <span className="pa-can"><b>Can ask to</b> {c.can.join(", ").toLowerCase()}, each off until you turn it on.</span>}
                <div className="pk-meta pa-tags">
                  {all && <span className="pk-tag">{c.kind === "department" ? "Department" : "Agent"}</span>}
                  {c.tags.map((t) => <span key={t.text} className={`pk-tag${t.tone ? ` ${t.tone}` : ""}`}>{t.text}</span>)}
                  <span className="pk-tag">{costWords(c.cost)}{c.cost.byHand ? "" : " on duty"}</span>
                </div>
              </Link>
            );
          })}
          {file && <FileTile upload={upload} />}
        </div>
      )}
      </>}
    </>
  );
}

const MAX = 200_000;
const kb = (n: number) => `${Math.max(1, Math.round(n / 1000))} KB`;

/**
 * Add from a file: the last tile of the grid. Dropping or choosing a pack file (or pasting one) checks it on the
 * server and opens a preview of what it adds, across the grid, before anything is kept; Save keeps it in the
 * business's packs and opens its page, where Add is. Nothing is added to the business from here.
 */
function FileTile({ upload }: { upload: Upload }) {
  const router = useRouter();
  const [file, setFile] = useState<{ name: string; size: number } | null>(null);
  const [paste, setPaste] = useState(false);
  const [text, setText] = useState("");
  const [check, setCheck] = useState<Check | null>(null);
  const [over, setOver] = useState(false);
  const [busy, start] = useTransition();
  const seq = useRef(0);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => { if (timer.current) clearTimeout(timer.current); }, []);

  // checked on the server a moment after the text stops changing; an older answer never replaces a newer one
  function changeText(next: string, wait = 350) {
    setText(next);
    if (timer.current) clearTimeout(timer.current);
    const n = ++seq.current;
    if (!next.trim()) { setCheck(null); return; }
    timer.current = setTimeout(() => { upload(next, false).then((r) => { if (n === seq.current) setCheck(r); }, () => undefined); }, wait);
  }
  async function onFile(f: File | undefined) {
    if (!f) return;
    setFile({ name: f.name.slice(0, 80), size: f.size }); setPaste(false);
    if (f.size > MAX) { changeText(""); setCheck({ ok: false, problems: [`A pack is at most ${MAX / 1000} KB; this file is ${kb(f.size)}.`], text: "" }); return; }
    changeText(await f.text(), 0);
  }
  function reset() { seq.current++; if (timer.current) clearTimeout(timer.current); setFile(null); setPaste(false); setText(""); setCheck(null); }
  const save = () => start(async () => {
    const r = await upload(text, true).catch((e: unknown) => ({ ok: false as const, problems: [e instanceof Error ? e.message : "Something went wrong."], text: "" }));
    if (r.ok) router.push(packHref(r.id)); else setCheck(r);
  });
  const drop = { onDragOver: (e: React.DragEvent) => { e.preventDefault(); setOver(true); }, onDragLeave: () => setOver(false), onDrop: (e: React.DragEvent) => { e.preventDefault(); setOver(false); onFile(e.dataTransfer.files?.[0]); } };

  if (!file && !paste) return (
    <label className={`pa-file${over ? " over" : ""}`} {...drop}>
      <b>Add from a file</b>
      <span>Drop a pack file here. You see what it adds before anything is created.</span>
      <input type="file" accept=".json,application/json" className="pa-file-in" onChange={(e) => { onFile(e.target.files?.[0]); e.target.value = ""; }} />
      <button type="button" className="pa-paste" onClick={(e) => { e.preventDefault(); setPaste(true); }}>or paste it</button>
    </label>
  );
  return (
    <section className={`pa-prev${over ? " over" : ""}`} aria-label="A pack file, before it’s kept" {...drop}>
      <div className="pa-prev-h">
        <div><b>{check?.ok ? check.name : file ? file.name : "Paste a pack"}</b><span>{file ? `${file.name}, ${kb(file.size)}` : "The pack’s JSON, as someone gave it to you"}</span></div>
        <button type="button" className="dp-btn" onClick={reset}>Cancel</button>
      </div>
      {paste && <textarea className="pf-code" aria-label="Pack JSON" spellCheck={false} autoFocus placeholder={'{ "id": "my-pack", "kind": "department", "version": 1, … }'} value={text} onChange={(e) => changeText(e.target.value)} />}
      {!check && text.trim() !== "" && <span className="dp-note" role="status">Checking…</span>}
      {check?.ok && (
        <div className="pa-prev-cols">
          <div className="xpg-body">
            <span className="pk-h6">Checked</span>
            <Lines good lines={check.holds} />
            <div className="pk-box warn"><b>Nobody reviewed this pack.</b> It’s checked by the same code as built-in packs, but its instructions are the author’s words. You read every one on its page before you add it.</div>
            <div className="xpg-acts">
              <button type="button" className="dp-btn dark" disabled={busy} onClick={save}>{busy ? "Saving…" : "Save to your packs"}</button>
              <span className="dp-note">Saving keeps it in your packs and opens its page. Nothing is added to your business until you add it there.</span>
            </div>
          </div>
          <div className="xpg-body"><span className="pk-h6">What it adds</span><PackHolds p={check.preview} /></div>
        </div>
      )}
      {check && !check.ok && <div className="xpg-body">
        <span className="pk-h6">This file can’t be used. Fix these in the file and try again</span>
        <Lines lines={check.problems} />
      </div>}
    </section>
  );
}

/** Fill an open seat on an agent pack's page: what it can ask to do as toggles that start off, then Add. */
export function FillSeat({ pack, seat, install }: { pack: { id: string; name: string; can: { id: string; label: string }[] }; seat: FillingSeat; install: (id: string, seatId: string, grants: string[], name: string) => Promise<{ ok: boolean; text: string; agentId?: string }> }) {
  const router = useRouter();
  const [on, setOn] = useState<string[]>([]);
  const [msg, setMsg] = useState<string | null>(null);
  const [busy, start] = useTransition();
  const add = () => start(async () => {
    try { const r = await install(pack.id, seat.id, on, pack.name); if (r.ok && r.agentId) router.push(agentHref(r.agentId)); else setMsg(r.text); } catch (e) { setMsg(e instanceof Error ? e.message : "Something went wrong."); }
  });
  return (
    <>
      <span className="pk-h6">Fill {seat.title}</span>
      <span className="pm-note">{seat.dept}{seat.head ? `, under ${seat.head}` : ""}</span>
      {pack.can.length > 0 && <>
        <span className="pk-h6">Can do (all start off)</span>
        <div className="pk-list">{pack.can.map((t) => {
          const lit = on.includes(t.id);
          return (
            <div key={t.id} className="pk-li"><span className="t"><b>{t.label}</b><small>Each one is a draft for your OK.</small></span>
              <button type="button" className="dp-tog" aria-pressed={lit} aria-label={`${t.label}: ${lit ? "on" : "off"}`} onClick={() => setOn((xs) => (lit ? xs.filter((y) => y !== t.id) : [...xs, t.id]))}><i /></button></div>
          );
        })}</div>
      </>}
      <div className="pk-box"><b>It joins {seat.head ? `under ${seat.head}` : seat.dept}, off duty.</b> Its playbook waits for your OK, and nothing runs until you put it on duty.</div>
      <button type="button" className="dp-btn dark pm-add" disabled={busy} onClick={add}>{busy ? "Adding…" : `Add ${pack.name}`}</button>
      <span className="pm-note" role="status">{msg ?? "Only the owner can add a pack. If anything fails, nothing is left behind."}</span>
    </>
  );
}

/** Add on a department pack's page: this page is the confirm step, so one tap installs and lands on the department. */
export function AddPackButton({ id, name, install }: { id: string; name: string; install: (id: string) => Promise<{ ok: boolean; text: string; href?: string }> }) {
  const router = useRouter();
  const [msg, setMsg] = useState<string | null>(null);
  const [busy, start] = useTransition();
  const add = () => start(async () => {
    try { const r = await install(id); if (r.ok && r.href) router.push(r.href); else setMsg(r.text); } catch (e) { setMsg(e instanceof Error ? e.message : "Something went wrong."); }
  });
  return (
    <>
      <button type="button" className="dp-btn dark pm-add" disabled={busy} onClick={add}>{busy ? "Adding…" : `Add ${name}`}</button>
      <span className="pm-note" role="status">{msg ?? "Only the owner can add a pack. If anything fails, nothing is left behind."}</span>
    </>
  );
}
