"use client";
// An agent's own page (docs/department-pages.md, "Pages instead of drawers" slice 1), as in the approved mockup: a
// hero with its job, then its four Scoreboard tiles and three tabs: How it works (its work on the left (results first, drafts waiting on you inline) and how it
// works on the right, written as sentences), Desk (dashboard/components/desk.tsx, agent desk slice 1), Skills (dashboard/components/skills.tsx, skills library slice 1) and Scoreboard (dashboard/components/agentScoreboard.tsx). Each part has its own Change that opens in place, one at a time. Every
// change goes through the server actions the agent sheet used, with their checks: a new job, reads, can do, model
// or where it saves its result makes a draft version, shown in the banner at the top until a clean try and Go live.
import Link from "next/link";
import { useCallback, useEffect, useOptimistic, useState, useTransition } from "react";
import type { AgentPageData } from "@/dashboard/agentPage";
import { clock, dayLabel, initialsOf, runFoot, runState, runTitle, type FeedRun } from "@/dashboard/dept-feed";
import { daysOf, type AgentTime } from "@/core/flow-rules";
import { notionId } from "@/core/settings-rules";
import type { HeadState, UpTo } from "@/dashboard/handoff-rules";
import { t12 } from "@/dashboard/format";
import { switchKind, switchWords, type RunsOnChoice } from "@/dashboard/runs-on-rules";
import { Desk } from "@/dashboard/components/desk";
import { AgentSkills } from "@/dashboard/components/skills";
import type { DeskSince, KeepWhere } from "@/core/learning-rules";
import { LongRunCard, RunLengthEditor } from "./longRun";
import { MAX_SUMMARY, TRUST_WORDS, draftWords, howSummary, playbookWords, readSummary, tabSearch, versionLine, waitingWords, type AgentPart, type AgentTab, type GlanceFact } from "@/dashboard/agent-page-rules";
import { RoutineFields, RunsOnPicker } from "./runsOn";
import { ChipMark, Mark } from "./mark";
import { CodeWork } from "./codeWork";
import { AgentScoreboard, ScoreTiles } from "./agentScoreboard";
import { FinishedCard, RetireDialog, RetireHint, RetiredBar, StageStrip, TrainingCard } from "./agentLife";
import { RateRow, type RateSave } from "./rateRow";
import { allowLocked } from "@/core/lifecycle-rules";
import { HandOut } from "./handOut";
import { AskYou } from "./askYou";
import type { ScoreInput } from "@/core/scoreboard-rules";

type Result = { ok: boolean; text: string };
export interface AgentActions {
  duty: (on: boolean) => Promise<Result>;
  run: () => Promise<Result>;
  time: (t: AgentTime | null, confirmed: boolean) => Promise<Result>;
  budget: (v: number) => Promise<Result>;
  save: (draft: unknown, note: string) => Promise<Result>;
  tryIt: () => Promise<Result & { runId?: string }>;
  goLive: (version: number, keep: null, confirmed: boolean) => Promise<Result>;
  forget: (memoryId: string) => Promise<Result>;
  /** Lessons (docs/learning.md, slice 2): Keep where picked and Discard; null when the member isn't an approver. */
  keep: ((memoryId: string, where: KeepWhere) => Promise<Result>) | null;
  discard: ((memoryId: string) => Promise<Result>) | null;
  /** The member is the owner (Keep for a department, everyone or the Handbook). */
  owner: boolean;
  /** "Since its last run" on the Desk, read when the Desk opens. */
  since: () => Promise<DeskSince>;
  /** The Desk (agent desk slice 1): the owner's own notebook line and words for where it left off. Null when not the owner. */
  deskAdd: ((text: string) => Promise<Result>) | null;
  deskLeftOff: ((text: string) => Promise<Result>) | null;
  /** Desk files (agent desk slice 2), owner only. */
  deskFileStart: ((name: string, bytes: number) => Promise<Result & { upload?: { id: string; name: string; url: string; type: string } }>) | null;
  deskFileDone: ((id: string, name: string) => Promise<Result>) | null;
  deskFileRemove: ((id: string) => Promise<Result>) | null;
  /** Skills (docs/skills.md, skills library slice 1): switch one of the library's skills on or off for it, owner only. */
  skillOn: ((skillId: string, on: boolean) => Promise<Result>) | null;
  skillKeep: ((id: string) => Promise<Result>) | null;
  lessonToSkill: ((lessonId: string, skillId: string) => Promise<Result>) | null;
  skillDiscard: ((id: string) => Promise<Result>) | null;
  /** Run length and Stop on a long run (agent desk slice 3), owner only. Null for anyone else. */
  runLength: ((length: string, capUsd: number, confirmed: boolean) => Promise<Result>) | null;
  stopRun: ((runId: string) => Promise<Result>) | null;
  goBack: (version: number, confirmed: boolean) => Promise<Result>;
  /** An agent that runs in Claude (live events slice 2): its routine. */
  routineSave: (routine: string, token: string) => Promise<Result>;
  routineRemove: () => Promise<Result>;
  /** Code work (engineering isolation slice 2): its repo and open pull request limit. Null when the member isn't an approver. */
  code: ((repo: string | null, maxOpen: number) => Promise<Result>) | null;
  /** Runs on (card 405): moves it to a Claude routine or into OPERATOR, owner only, checked on the server. */
  runsOn: (choice: RunsOnChoice, confirmed: boolean) => Promise<Result>;
  /** Card 385: moves it to another department (or an open seat in its own), owner only, checked on the server. */
  place: (deptId: string, seatId: string | null) => Promise<Result>;
  /** "After another agent finishes" (card 400): run after that agent in its scheduled chain. */
  follow: (afterId: string, passAlong: boolean, confirmed: boolean) => Promise<Result>;
  /** Approves the playbook that waits, keeping the ticked steps (by index). Null when the member isn't an approver. */
  playbook: ((id: number, keep: number[]) => Promise<Result>) | null;
  /** Its one-line summary (agent page summary slice 1): goes live at once, owner only. Null for anyone else. */
  summary: ((text: string) => Promise<Result>) | null;
  /** Off / Ask me / Allow for one action (connections at a glance slice 2): live at once, owner only. Null for anyone else. */
  use: ((catalogId: string, use: "off" | "ask" | "allow", confirmed: boolean) => Promise<Result>) | null;
  /** Hand out work (docs/handoffs.md): the owner's Off / Ask me / Allow for the company seat's agent. */
  handOut?: ((use: "off" | "ask" | "allow", confirmed: boolean) => Promise<Result>) | null;
  askYou?: ((use: "off" | "allow", confirmed: boolean) => Promise<Result>) | null;
  /** Its number on the Scoreboard (scoreboard slice 1): owner only, checked on the server. Null for anyone else. */
  number: ((input: ScoreInput | null) => Promise<Result>) | null;
  /** Good or Not this on one of its runs (react, docs/lifecycle.md). Null when the member isn't an approver. */
  rate: ((runId: string, itemId: null, verdict: string, text: string, scope: string) => Promise<Result>) | null;
  /** Let it run on its own, and Skip training: owner only. Null for anyone else. */
  graduate: (() => Promise<Result>) | null;
  skip: ((confirmed: boolean) => Promise<Result>) | null;
  /** Send back to training: an approver may (it only restricts). Null for a viewer. */
  back: (() => Promise<Result>) | null;
  /** Retire (slice 2): what it would do, then the retire itself after the confirm; and Rehire. Owner only, null for anyone else. */
  retirePreview: (() => Promise<Result & { lines?: { head: string; sub: string }[] }>) | null;
  retire: ((why: string, confirmed: boolean) => Promise<Result>) | null;
  rehire: (() => Promise<Result>) | null;
  /** Keep (slice 3): snooze OPERATOR's retire suggestion for 30 days. Owner only. */
  keepOn: (() => Promise<Result>) | null;
}

const DAY_KEYS = [1, 2, 3, 4, 5, 6, 0];
const DAY_LETTER = ["S", "M", "T", "W", "T", "F", "S"];
const DAY_NAME = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const ARROW = <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" aria-hidden="true"><path d="M5 12h14M13 6l6 6-6 6" /></svg>;
const BIG_ARROW = <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><path d="M5 12h14M13 6l6 6-6 6" /></svg>;
const UP = <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" aria-hidden="true"><path d="M12 19V5M6 11l6-6 6 6" /></svg>;
const DOTS = <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><circle cx="5" cy="12" r="1.8" /><circle cx="12" cy="12" r="1.8" /><circle cx="19" cy="12" r="1.8" /></svg>;
const BACK = <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M15 18l-6-6 6-6" /></svg>;
/** The Move picker's value for a new seat under the head; any other value is an open seat's id. */
const NEW_SEAT = "new";
const asksConfirm = (r: Result) => !r.ok && /^Confirm first/.test(r.text);
const HEAD_LINE: Record<HeadState, (when: string | null, reader: string) => string> = {
  before: (w, r) => `Runs ${w}, before ${r}`,
  after: (w, r) => `Runs ${w}, after ${r}, so ${r} sees the day before’s`,
  none: () => "No schedule, so no report yet",
  open: () => "No agent in this seat",
  you: () => "You hold this seat",
};
const UP_LINE: Record<Exclude<UpTo["state"], "before">, (me: string, reader: string) => string> = {
  none: (me, r) => `${me} has no schedule, so ${r} has nothing from this department yet.`,
  after: (me, r) => `${me} runs after ${r}, so ${r} sees the day before’s report.`,
  reader_manual: (_me, r) => `${r} has no schedule, so it reads this only when you press Run now.`,
};
const PART_TITLE: Record<AgentPart, string> = {
  job: "A good result", when: "When it runs", reads: "Reads", can: "Can do", saves: "Saves its result to",
  runs: "Runs on", where: "Where it sits", length: "Run length",
};

/** A part of How it works: its title and Change, then its summary, or its editor when it is the open one. */
function Part({ k, open, onChange, summary, editor, canChange = true, title }: { k: AgentPart; open: AgentPart | null; onChange: (p: AgentPart) => void; summary: React.ReactNode; editor?: React.ReactNode; canChange?: boolean; title?: string }) {
  const on = open === k && !!editor;
  return (
    <div className={`apg-part${on ? " on" : ""}`} id={`part-${k}`}>
      <div className="apg-part-h"><b>{title ?? PART_TITLE[k]}</b>
        {canChange && editor && !on && <button type="button" className="apg-chg" onClick={() => onChange(k)}>Change</button>}
      </div>
      {on ? editor : summary}
    </div>
  );
}

export interface Crumb { label: string; href: string }

const CLOCK = <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" aria-hidden="true"><circle cx="12" cy="12" r="9" /><path d="M12 7v5l3 2" /></svg>;
const EYE = <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" aria-hidden="true"><path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z" /><circle cx="12" cy="12" r="3" /></svg>;
const CHECK = <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M5 12l5 5L20 7" /></svg>;

/** One fact at the top (agent page summary slice 1): its title, its words or chips with their marks, and a line under. */
function Fact({ icon, title, f, marks }: { icon: React.ReactNode; title: string; f: GlanceFact; marks: AgentPageData["marks"] }) {
  return (
    <div className="apg-fact">
      <span className="t">{icon}{title}</span>
      {f.value && <b>{f.value}</b>}
      {f.chips && f.chips.length > 0 && <span className="chips">{f.chips.map((c) => <span key={`${c.mark}:${c.label}`} className="chip"><ChipMark m={c.mark ? marks[c.mark] : undefined} />{c.label}</span>)}</span>}
      <span className="s">{f.sub}</span>
    </div>
  );
}

export function AgentPage({ d, tz, now, controls, act, part = null, fill = null, tab: tabIn = "how", exportHref = null, crumbs, back, reviewHref, hue }: {
  d: AgentPageData; tz: string; now: number; controls: boolean; act: AgentActions;
  /** The part opened from the address (?change=). */
  part?: AgentPart | null;
  /** A head's "Give it a time" (card 400): When it runs opens with this schedule set; nothing saves until Save. */
  fill?: { time: string; days: number[] } | null;
  /** The tab opened from the address (?tab=score); a part to change always opens How it works. */
  tab?: AgentTab;
  exportHref?: string | null;
  /** Where it sits, above its name (its department, then Agents), and the phone's back button. */
  crumbs: Crumb[]; back: Crumb;
  /** Approvals, where a waiting draft is reviewed. */
  reviewHref: string;
  hue: string;
}) {
  const [busy, start] = useTransition();
  const [toast, setToast] = useState<string | null>(null);
  const [confirm, setConfirm] = useState<string | null>(null);
  const [open, setOpen] = useState<AgentPart | null>(fill ? "when" : part);
  // the phone folds How it works into one row until it is opened (always open on a wider screen)
  const [how, setHow] = useState(!!(fill || part));
  const [versions, setVersions] = useState(false);
  const [seeChanges, setSeeChanges] = useState(false);
  const [openRun, setOpenRun] = useState<string | null>(null);
  const [tab, setTab] = useState<AgentTab>(fill || part ? "how" : tabIn);
  // a soft navigation to this page with another ?tab= follows it
  const [tabWas, setTabWas] = useState(tabIn);
  if (tabWas !== tabIn) { setTabWas(tabIn); setTab(tabIn); }
  // a tab is this page's own state: the address follows it without a trip to the server, keeping the rest of it
  const showTab = (t: AgentTab) => {
    setTab(t);
    const l = window.location;
    window.history.replaceState(window.history.state, "", `${l.pathname}${tabSearch(l.search, t)}${l.hash}`);
  };
  const openHow = (id: string) => { showTab("how"); requestAnimationFrame(() => document.getElementById(id)?.scrollIntoView({ behavior: "smooth", block: "start" })); };
  const openScore = (id: string) => { showTab("score"); requestAnimationFrame(() => document.getElementById(id)?.scrollIntoView({ behavior: "smooth", block: "start" })); };
  // the form for the open part, from what the server drew; a fresh draw (after a save) starts it over
  const init = (withFill = false) => ({
    job: d.spec?.directive ?? "", sum: d.spec?.mandate ?? "", model: d.spec?.model ?? "", tools: [...(d.spec?.tools ?? [])],
    where: (d.claude ? "claude" : "operator") as "claude" | "operator",
    days: withFill && fill ? fill.days : d.days, time: withFill && fill ? fill.time : d.time, manual: withFill && fill ? false : d.manual, budget: d.budget.toFixed(2),
    good: d.spec?.goodResult ?? "", len: d.runLength.length, lcap: d.runLength.capUsd.toFixed(2),
    pages: [...(d.spec?.notionPages ?? [])], from: [...(d.spec?.readsFrom ?? [])], reportPage: d.spec?.reportPage ?? null,
  });
  const [f, setF] = useState(() => init(true));
  const [drawn, setDrawn] = useState(d);
  // the steps of a waiting playbook the approver unticked (by index), so they are left out when it is approved
  const [drop, setDrop] = useState<number[]>([]);
  if (drawn !== d) { setDrawn(d); setF(init()); setConfirm(null); setDrop([]); }
  const [addPage, setAddPage] = useState<"read" | "report" | null>(null);
  const [link, setLink] = useState(""), [linkLabel, setLinkLabel] = useState("");
  const [rt, setRt] = useState({ routine: "", token: "" });
  const [pick, setPick] = useState(false);
  const [fol, setFol] = useState<{ open: boolean; after: string; pass: boolean; confirm: string | null }>({ open: false, after: "", pass: true, confirm: null });
  const [later, setLater] = useState(false);
  const firstPlace = () => {
    const ds = d.places ?? [];
    const x = ds.find((p) => p.id !== d.deptId && p.spots.length) ?? ds.find((p) => p.spots.length) ?? ds[0];
    return { dept: x?.id ?? "", spot: x?.spots[0] ? x.spots[0].seatId ?? NEW_SEAT : "" };
  };
  const [mv, setMv] = useState(firstPlace);
  useEffect(() => { if (!toast) return; const t = setTimeout(() => setToast(null), 3200); return () => clearTimeout(t); }, [toast]);

  const set = (p: Partial<ReturnType<typeof init>>) => { setF((x) => ({ ...x, ...p })); setConfirm(null); };
  const say = (r: Result) => setToast(r.text);
  const fail = (e: unknown) => setToast(e instanceof Error ? e.message : "Something went wrong.");
  const [doing, setDoing] = useState<string | null>(null);
  const go = (fn: () => Promise<Result>, key?: string) => { setDoing(key ?? null); start(async () => { try { say(await fn()); } catch (e) { fail(e); } }); };
  /** Opens one part's Change in place (closing any other) with the form as the server drew it. */
  const change = (p: AgentPart | null) => {
    if (p) showTab("how");
    setOpen(p); setHow(true); setF(init()); setConfirm(null); setPick(false); setAddPage(null); setLater(false);
    setFol({ open: false, after: "", pass: true, confirm: null });
    if (p === "where") setMv(firstPlace());
  };

  const operator = !!d.spec && f.where === "operator";
  const budgetN = Number(f.budget);
  const dayChoice = daysOf(f.days);
  const choice: RunsOnChoice = f.where === "claude" ? { on: "claude" } : { on: "operator", model: f.model };
  const kind = switchKind({ on: d.claude ? "claude" : "operator", model: d.spec?.model ?? null }, choice);
  const switching = kind === "to_claude" || kind === "to_operator";
  const sw = switchWords(kind, d.name, d.models.find((m) => m.id === f.model)?.label);
  const toggleTool = (id: string) => set({ tools: f.tools.includes(id) ? f.tools.filter((t) => t !== id) : [...f.tools, id] });
  // Can do (connections at a glance slice 2): each action's Off / Ask me / Allow is the live setting, the same one as on
  // a connection's Tools tab; a pick that lets it do more asks for a confirm first, as the server says
  const [useAsk, setUseAsk] = useState<{ id: string; use: "off" | "ask" | "allow"; label: string; text: string } | null>(null);
  const pickOfTool = (id: string): "off" | "ask" | "allow" => (!d.spec?.tools.includes(id) ? "off" : (d.trust[id] ?? "draft") === "draft" ? "ask" : "allow");
  const pickUse = (id: string, label: string, use: "off" | "ask" | "allow", confirmed = false) => {
    if (!act.use) return;
    setDoing("use");
    start(async () => {
      try {
        const r = await act.use!(id, use, confirmed);
        if (asksConfirm(r)) { setUseAsk({ id, use, label, text: r.text.replace(/^Confirm first: this /, "") }); return; }
        setUseAsk(null); say(r);
      } catch (e) { fail(e); }
    });
  };

  /** Saves the open part's words as a new draft version, through the same action the sheet used. */
  function saveSpec(patch: Record<string, unknown>) {
    if (!d.spec) return;
    start(async () => {
      try {
        const r = await act.save({ ...d.spec, ...patch }, "Changed on the agent page");
        say(r);
        if (r.ok) setOpen(null);
      } catch (e) { fail(e); }
    });
  }
  // the summary alone goes live at once (it is never sent to the model); with the job's words it rides on their draft
  const sumChanged = !!act.summary && readSummary(f.sum) !== readSummary(d.spec?.mandate);
  const saveSum = () => { if (act.summary) go(() => act.summary!(f.sum).then((r) => { if (r.ok) setOpen(null); return r; }), "summary"); };
  // how long a run may go lives in Run length now (agent desk slice 3); the job is its words only
  const jobPatch = () => ({ directive: f.job.trim(), goodResult: f.good.trim() });
  const jobWordsChanged = () => {
    if (!d.spec) return false;
    const p = jobPatch();
    return p.directive !== d.spec.directive || p.goodResult !== d.spec.goodResult;
  };
  // Run length (docs/desk.md, "Long runs"): live at once, owner only; anything that lets a run do or spend more asks a confirm
  const lengthChanged = f.len !== d.runLength.length || (f.len === "long" && Number(f.lcap) !== d.runLength.capUsd);
  function saveLength(confirmed: boolean) {
    if (!act.runLength) return;
    start(async () => {
      try {
        const r = await act.runLength!(f.len, Number(f.lcap), confirmed);
        if (asksConfirm(r)) { setConfirm(r.text); return; }
        say(r);
        if (r.ok) { setConfirm(null); setOpen(null); }
      } catch (e) { fail(e); }
    });
  }
  const saveJob = () => {
    if (!d.spec) return;
    if (!jobWordsChanged() && sumChanged) { saveSum(); return; }
    saveSpec(sumChanged && act.summary ? { ...jobPatch(), mandate: readSummary(f.sum) } : jobPatch());
  };
  function saveWhen(confirmed: boolean) {
    if (!f.manual && !dayChoice) { setToast("Pick at least one day."); return; }
    start(async () => {
      try {
        const r = await act.time(f.manual ? null : { days: dayChoice!, time: f.time }, confirmed);
        if (asksConfirm(r)) { setConfirm(r.text); return; }
        say(r);
        if (r.ok) { setConfirm(null); setOpen(null); }
      } catch (e) { fail(e); }
    });
  }
  function saveRuns(confirmed: boolean) {
    start(async () => {
      const said: string[] = [];
      try {
        if (switching) {
          const r = await act.runsOn(choice, confirmed);
          if (asksConfirm(r)) { setConfirm(r.text); return; }
          if (!r.ok) { setToast(r.text); return; }
          if (r.text) said.push(r.text);
        }
        if (Number.isFinite(budgetN) && Math.round(budgetN * 100) !== Math.round(d.budget * 100)) {
          const r = await act.budget(budgetN);
          if (!r.ok) { setToast(r.text); return; }
          said.push(r.text);
        }
        if (!switching && d.spec && f.where === "operator" && f.model !== d.spec.model) {
          const r = await act.save({ ...d.spec, model: f.model }, "Changed on the agent page");
          if (!r.ok) { setToast(r.text); return; }
          said.push(r.text);
        }
        setConfirm(null); setOpen(null);
        setToast(said.join(" ") || "Nothing changed.");
      } catch (e) { fail(e); }
    });
  }
  const usePage = () => {
    const id = notionId(link);
    if (!id) { setToast("That doesn’t look like a Notion page link. In Notion use Share, then Copy link."); return; }
    const page = { id, label: linkLabel.trim().slice(0, 60) || "Notion page" };
    if (addPage === "read") { if (!f.pages.some((x) => x.id === id)) set({ pages: [...f.pages, page].slice(0, 10) }); }
    else set({ reportPage: page });
    setLink(""); setLinkLabel(""); setAddPage(null);
  };
  const mvSpots = d.places?.find((p) => p.id === mv.dept)?.spots ?? [];
  const pickDept = (id: string) => { const sp = d.places?.find((p) => p.id === id)?.spots[0]; setMv({ dept: id, spot: sp ? sp.seatId ?? NEW_SEAT : "" }); };
  const move = () => start(async () => {
    try { const r = await act.place(mv.dept, mv.spot === NEW_SEAT ? null : mv.spot); say(r); if (r.ok) setOpen(null); } catch (e) { fail(e); }
  });
  const goLiveNow = () => start(async () => {
    try {
      const r = await act.goLive(d.version, null, false);
      if (asksConfirm(r)) { if (window.confirm(r.text)) say(await act.goLive(d.version, null, true)); return; }
      say(r);
    } catch (e) { fail(e); }
  });

  // the duty switch flips the moment it is tapped and goes back if the server refuses (click-speed slice 2)
  const [st, setSt] = useOptimistic(d.enabled);
  const duty = () => { const to = !st; go(() => { setSt(to); return act.duty(to); }, "duty"); };
  const runNow = () => go(act.run, "run");
  const runWord = busy && doing === "run" ? "Starting…" : "Run now";
  // hire, train and retire (docs/lifecycle.md): a rating, the owner's Let it run on its own and Skip training
  const locked = allowLocked(d.life?.stage ?? null);
  // the Rate row (docs/learning.md, slice 1) on every finished run; it keeps its own busy state, so the page never waits on it
  const rateOf = (runId: string): RateSave | null => (act.rate ? (verdict, text, scope) => act.rate!(runId, null, verdict, text, scope) : null);
  const done = (status: string) => status === "ok" || status === "failed";
  const skipNow = () => { if (!act.skip) return; go(async () => { const r = await act.skip!(false); if (asksConfirm(r) && window.confirm(r.text)) return act.skip!(true); return r; }, "skip"); };
  // retire and rehire (slice 2): the confirm reads what changes when it opens
  const [retiring, setRetiring] = useState(false);
  const retirePreview = act.retirePreview;
  const preview = useCallback(() => retirePreview ? retirePreview() : Promise.resolve({ ok: false, text: "Only an owner can retire an agent." }), [retirePreview]);

  const readsOn = d.reads.filter((r) => d.spec?.tools.includes(r.id));
  const canOn = d.can.filter((c) => d.spec?.tools.includes(c.id));
  const savesOn = d.reports.filter((r) => d.spec?.tools.includes(r.id));
  const whenWords = d.manual ? "Only when you press Run now" : d.schedule;
  const waitLine = waitingWords(d.waitingCount, d.waiting[0]?.title ?? null);
  const summary = d.spec?.mandate?.trim() ?? "";
  const draftOpen = !!d.spec && d.draft && !d.claude;
  const latest = d.runs[0] ?? null, rest = d.runs.slice(1, 8);
  const draftsOf = (r: FeedRun) => d.waiting.filter((w) => w.runId === r.id);

  const foot = (save: () => void, label = "Save", disabled = false, note?: string) => (
    <div className="apg-foot">
      {note && <span className="dp-note">{note}</span>}
      <button type="button" className="dp-btn" disabled={busy} onClick={() => change(null)}>Cancel</button>
      <button type="button" className="dp-btn dark" disabled={busy || disabled} onClick={save}>{label}</button>
    </div>
  );

  // the More menu: in the hero on a wide screen, in the floating header on a phone (one shows at a time)
  const more = (
    <details className="apg-more">
      <summary aria-label="More: move, export, versions">{DOTS}</summary>
      <div className="apg-menu" role="menu">
        {d.places && <button type="button" role="menuitem" onClick={(e) => { (e.currentTarget.closest("details") as HTMLDetailsElement).open = false; change("where"); }}>Move to another department</button>}
        {exportHref && <Link role="menuitem" href={exportHref}>Export as a pack</Link>}
        {d.versions.length > 1 && <button type="button" role="menuitem" onClick={(e) => { (e.currentTarget.closest("details") as HTMLDetailsElement).open = false; setVersions(true); setHow(true); }}>Earlier versions</button>}
        {d.life?.stage === "training" && act.skip && <button type="button" role="menuitem" onClick={(e) => { (e.currentTarget.closest("details") as HTMLDetailsElement).open = false; skipNow(); }}>Skip training</button>}
        {d.life?.stage === "own" && act.back && <button type="button" role="menuitem" onClick={(e) => { (e.currentTarget.closest("details") as HTMLDetailsElement).open = false; go(act.back!, "back"); }}>Send back to training</button>}
        {!d.retired && act.retire && <button type="button" role="menuitem" onClick={(e) => { (e.currentTarget.closest("details") as HTMLDetailsElement).open = false; setRetiring(true); }}>Retire {d.name}…</button>}
        <Link role="menuitem" href="/activity">Every run, on Activity</Link>
      </div>
    </details>
  );

  return (
    <div className="apg dp-tok" style={{ "--hue": hue } as React.CSSProperties}>
      <div className="apg-top">
        <Link href={back.href} className="apg-back" aria-label={`Back to ${back.label}`}>{BACK}</Link>
        <span className="apg-top-t">{back.label}</span>
        <nav aria-label="Breadcrumb" className="apg-crumb">
          {crumbs.map((c) => <span key={c.href}><Link href={c.href}>{c.label}</Link><span aria-hidden="true">/</span></span>)}
          <span className="me">{d.name}</span>
        </nav>
        {more}
      </div>

      {draftOpen && (
        <div className="apg-draft" role="status">
          <span className="w">{draftWords({ name: d.name, version: d.version, live: d.live })}{d.tried && <> {d.tried.clean ? `Its try worked on every step (${d.tried.at}).` : `Its latest try ${d.tried.why}.`}</>}</span>
          {d.atGoLive.length > 0 && <button type="button" className="lnk" aria-expanded={seeChanges} onClick={() => setSeeChanges((x) => !x)}>See changes</button>}
          {d.tried && <Link className="lnk" href={`/runs/${d.tried.runId}`}>How the try went</Link>}
          <button type="button" className="ghost" disabled={busy || !controls} onClick={() => go(act.tryIt, "try")}>{busy && doing === "try" ? "Trying…" : d.tried ? "Try again" : "Try it"}</button>
          <button type="button" className="solid" disabled={busy || !controls || !d.tried?.clean} onClick={goLiveNow}>Go live</button>
          {seeChanges && <ul className="apg-golive">{d.atGoLive.map((l) => <li key={l}>{l}</li>)}</ul>}
        </div>
      )}

      {d.playbook && (
        <section className="apg-draft apg-pb" id="playbook" aria-label={`${d.name}’s playbook`}>
          <span className="w">{playbookWords({ name: d.name, steps: d.playbook.steps.length, first: d.playbook.first, enabled: st })}</span>
          <ol className="apg-pb-steps">
            {d.playbook.steps.map((x, i) => (
              <li key={i}>
                <label>
                  <input type="checkbox" checked={!drop.includes(i)} disabled={busy || !act.playbook}
                    onChange={(e) => setDrop((xs) => (e.target.checked ? xs.filter((n) => n !== i) : [...xs, i]))} />
                  <span>{x}</span>
                </label>
              </li>
            ))}
          </ol>
          <span className="apg-pb-foot">
            <span className="n">{act.playbook ? (drop.length ? `Leaves out ${drop.length} step${drop.length === 1 ? "" : "s"}. ` : "Untick a step to leave it out. ") : "An approver or owner approves it. "}Later updates apply on their own.</span>
            {act.playbook && <button type="button" className="solid" disabled={busy || !controls || drop.length >= d.playbook.steps.length}
              onClick={() => { const pb = d.playbook!, keep = pb.steps.map((_, i) => i).filter((i) => !drop.includes(i)); go(() => act.playbook!(pb.id, keep), "playbook"); }}>
              {busy && doing === "playbook" ? "Approving…" : "Approve playbook"}</button>}
          </span>
        </section>
      )}

      <section className="apg-hero" aria-label={d.name}>
        <div className="apg-blob" aria-hidden="true" />
        <div className="apg-id">
          <div className="apg-av">{initialsOf(d.name)}</div>
          <div className="apg-nm">
            <div className="apg-nm1"><h1>{d.name}</h1><span>{d.role}{d.boss ? ` · reports to ${d.boss}` : ""}</span>{d.onProject && <Link href={`/projects/${d.onProject.id}`} className="apg-on">On: {d.onProject.title}</Link>}</div>
            {summary ? <p>{summary}</p> : act.summary && d.spec && <p className="apg-nosum">No summary yet. <button type="button" className="lnk" onClick={() => change("job")}>Say what it does in one line</button></p>}
          </div>
          <div className="apg-acts">
            <button type="button" className="apg-duty" aria-pressed={st} aria-label={st ? "On duty" : "Off duty"} disabled={busy || !!d.retired} title={d.retired ? "Retired: rehire it first" : undefined} onClick={duty}><i><b /></i><span>{st ? "On duty" : "Off duty"}</span></button>
            <button type="button" className="apg-run" disabled={busy || !controls} title={controls ? undefined : "Real runs are off on this OPERATOR"} onClick={runNow}>{runWord}</button>
            {more}
          </div>
        </div>
        <div className="apg-glance" aria-label={`${d.name} at a glance`}>
          <Fact icon={CLOCK} title="How often" f={d.glance.often} marks={d.marks} />
          <Fact icon={EYE} title="Reads" f={d.glance.reads} marks={d.marks} />
          <Fact icon={CHECK} title="Can do" f={d.glance.can} marks={d.marks} />
        </div>
      </section>

      {d.retired && <RetiredBar name={d.name} since={d.retired.since} busy={busy && doing === "rehire"} rehire={act.rehire ? () => go(act.rehire!, "rehire") : null} />}
      {d.hint && !d.retired && <RetireHint name={d.name} hint={d.hint} busy={busy && doing === "keep"} keep={act.keepOn ? () => go(act.keepOn!, "keep") : null} retire={act.retire ? () => setRetiring(true) : null} />}
      {retiring && act.retire && <RetireDialog name={d.name} preview={preview} retire={(why) => act.retire!(why, true)} onClose={() => setRetiring(false)} onDone={(r) => { setRetiring(false); say(r); }} />}
      {d.life && <StageStrip life={d.life} name={d.name} />}
      {d.life?.stage === "training" && (d.life.finished
        ? <FinishedCard name={d.name} owner={!!act.graduate} busy={busy && doing === "graduate"} onGo={() => act.graduate && go(act.graduate, "graduate")} />
        : <TrainingCard life={d.life} name={d.name} />)}

      {waitLine && (
        <Link href={reviewHref} className="asb-wait"><b>{waitLine.lead}{waitLine.more && <span> · {waitLine.more}</span>}</b><span>Review</span></Link>
      )}

      <ScoreTiles s={d.score} owner={!!act.number} onOpen={openScore} />

      <div className="asb-tabs" role="tablist" aria-label={`${d.name}’s page`}>
        <button type="button" role="tab" id="tab-how" aria-selected={tab === "how"} aria-controls="panel-how" onClick={() => showTab("how")}>How it works</button>
        <button type="button" role="tab" id="tab-desk" aria-selected={tab === "desk"} aria-controls="panel-desk" onClick={() => showTab("desk")}>Desk</button>
        <button type="button" role="tab" id="tab-skills" aria-selected={tab === "skills"} aria-controls="panel-skills" onClick={() => showTab("skills")}>Skills</button>
        <button type="button" role="tab" id="tab-score" aria-selected={tab === "score"} aria-controls="panel-score" onClick={() => showTab("score")}>Scoreboard</button>
      </div>

      {tab === "desk" && (
        <Desk agentId={d.id} desk={d.desk} name={d.name} deptName={d.deptName} rated={d.rated} tz={tz} now={now} busy={busy} run={go}
          toSkill={act.lessonToSkill && d.skills && !d.skills.missing && d.skills.mine.length ? { skills: d.skills.mine.map((m) => ({ id: m.id, title: m.title })), add: act.lessonToSkill } : null}
          act={{ forget: act.forget, keep: act.keep, discard: act.discard, owner: act.owner, since: act.since, add: act.deskAdd, leftOff: act.deskLeftOff, fileStart: act.deskFileStart, fileDone: act.deskFileDone, fileRemove: act.deskFileRemove, rate: act.rate ? (runId: string) => rateOf(runId)! : null }} />
      )}

      {tab === "skills" && <AgentSkills v={d.skills} name={d.name} owner={act.owner} on={act.skillOn} keep={act.skillKeep} discard={act.skillDiscard} busy={busy} run={(fn) => go(fn)} />}

      {tab === "score" && (
        <div role="tabpanel" id="panel-score" aria-labelledby="tab-score">
          <AgentScoreboard s={d.score} name={d.name} onSeeRuns={() => openHow("apg-work-h")} act={act.number} busy={busy && doing === "number"} run={(fn) => go(fn, "number")} />
        </div>
      )}

      <div className="apg-cols" role="tabpanel" id="panel-how" aria-labelledby="tab-how" hidden={tab !== "how"}>
        <section className="apg-work" aria-labelledby="apg-work-h">
          <h2 id="apg-work-h">Its work</h2>
          {d.longLive && <LongRunCard agentId={d.id} initial={d.longLive} startedAt={d.runs.find((r) => r.id === d.longLive!.runId)?.at ?? new Date(now - d.longLive.minutes * 60_000).toISOString()} tz={tz} stop={act.stopRun} />}
          {!latest && <div className="apg-run1"><p className="dp-note">No runs in the last 60 days. Press Run now, and what it did shows here.</p></div>}
          {latest && (() => {
            const s = runState(latest.status, latest.inClaude);
            const mine = draftsOf(latest);
            return (
              <div id={`run-${latest.id}`} className={`apg-run1${mine.length ? " warn" : ""}`}>
                <div className="apg-run1-h"><b>{dayLabel(latest.at, tz, now)} {clock(latest.at, tz)}</b><span>{runTitle(latest.trigger)} · {latest.long ? "Long · " : ""}{runFoot(latest.steps, latest.at, latest.endedAt, latest.costUsd)}{s.look !== "ok" ? ` · ${s.word}` : ""}</span>
                  {latest.session ? <a href={latest.session} target="_blank" rel="noopener noreferrer">Open in Claude</a> : <Link href={`/runs/${latest.id}`}>How it thought</Link>}</div>
                {latest.result && <p className={s.look === "bad" ? "bad" : undefined}>{latest.result}</p>}
                {done(latest.status) && !latest.inClaude && <div className="rt-host"><span className="rt-q">How did {d.name} do?</span><RateRow name={d.name} deptName={d.deptName} rated={d.rated[latest.id] ?? null} save={rateOf(latest.id)} /></div>}
                {latest.lines.length > 0 && (s.look === "live" || openRun === latest.id) && <ul className="dp-steps">{latest.lines.map((l, i) => <li key={i} className={l.state}><span className="ck" /><span>{l.label}</span></li>)}</ul>}
                {latest.lines.length > 0 && s.look !== "live" && <button type="button" className="apg-steps" aria-expanded={openRun === latest.id} onClick={() => setOpenRun(openRun === latest.id ? null : latest.id)}>{openRun === latest.id ? "Hide its steps" : "Its steps"}</button>}
                {mine.length > 0 && (
                  <div className="apg-drafts">
                    {mine.map((w) => <Link key={w.id} href={reviewHref}><span>Draft · needs you</span><b>{w.title}</b><i>Review</i></Link>)}
                  </div>
                )}
              </div>
            );
          })()}
          {rest.length > 0 && (
            <div className="apg-line">
              {rest.map((r) => {
                const s = runState(r.status, r.inClaude);
                const mine = draftsOf(r);
                return (
                  <div key={r.id} id={`run-${r.id}`} className="apg-line-i">
                    <span className="m">{dayLabel(r.at, tz, now)} {clock(r.at, tz)}{r.trigger === "manual" ? " · Run by hand" : r.trigger === "event" ? " · Started by an event" : ""} · {mine.length ? `${mine.length} need${mine.length === 1 ? "s" : ""} you` : s.word}</span>
                    {r.result && <p className={s.look === "bad" ? "bad" : undefined}>{r.result}</p>}
                    {done(r.status) && !r.inClaude && <div className="rt-host"><RateRow name={d.name} deptName={d.deptName} rated={d.rated[r.id] ?? null} save={rateOf(r.id)} /></div>}
                    <span className="lk">{mine.length > 0 && <Link href={reviewHref}>Review</Link>}{r.session ? <a href={r.session} target="_blank" rel="noopener noreferrer">Open in Claude</a> : <Link href={`/runs/${r.id}`}>How it thought</Link>}</span>
                  </div>
                );
              })}
              <Link href="/activity" className="apg-older">Older runs</Link>
            </div>
          )}
        </section>

        <section className="apg-how" aria-labelledby="apg-how-h">
          <button type="button" className="apg-how-row" aria-expanded={how} onClick={() => setHow((x) => !x)}>How it works<span>{howSummary({ when: d.manual ? "When you ask" : d.schedule, reads: readsOn.length, can: canOn.length })}</span></button>
          <h2 id="apg-how-h">How it works</h2>
          <div className={`apg-how-b${how ? " on" : ""}`}>
            <div className="apg-card">
              {!d.spec && <div className="apg-part"><span className="dp-note">{d.name} has no saved version to change.</span></div>}

              {d.spec && (d.claude ? (
                <Part open={open} onChange={change} k="job" title="Its job" canChange={!!act.summary} summary={<>
                  <span className="apg-txt pre">{d.spec.directive || "No job saved."}</span>
                  <span className="dp-note">Sent with every run. Change it in the routine’s prompt on claude.ai.</span>
                </>} editor={act.summary ? <div className="apg-ed">
                  <label htmlFor="apg-sum">What it does, in one line</label>
                  <input id="apg-sum" maxLength={MAX_SUMMARY} value={f.sum} onChange={(e) => set({ sum: e.target.value })} />
                  <span className="dp-note">Shown under its name on its page. Up to {MAX_SUMMARY} characters, {readSummary(f.sum).length} used.</span>
                  {foot(saveSum, "Save", !sumChanged, "Its job stays in the routine’s prompt on claude.ai.")}
                </div> : undefined} />
              ) : (
                <Part open={open} onChange={change} k="job" summary={<>
                  <span className="apg-txt">{d.spec.goodResult || "Not written yet. Say what a good result looks like, and it checks its work against it."}</span>
                </>} editor={<div className="apg-ed">
                  {act.summary && <>
                    <label htmlFor="apg-sum">What it does, in one line</label>
                    <input id="apg-sum" maxLength={MAX_SUMMARY} value={f.sum} onChange={(e) => set({ sum: e.target.value })} />
                    <span className="dp-note">Shown under its name on its page. Up to {MAX_SUMMARY} characters, {readSummary(f.sum).length} used.</span>
                  </>}
                  <label htmlFor="apg-job">The job</label>
                  <textarea id="apg-job" maxLength={4000} value={f.job} onChange={(e) => set({ job: e.target.value })} />
                  <span className="dp-note">In your words. It follows this on every run.</span>
                  <label htmlFor="apg-good">What a good result looks like</label>
                  <textarea id="apg-good" maxLength={1000} value={f.good} onChange={(e) => set({ good: e.target.value })} />
                  {foot(saveJob, jobWordsChanged() || !sumChanged ? "Save as a draft" : "Save", false, "A change to the job saves a draft version: it runs after one clean try and your Go live. The summary alone saves straight away.")}
                </div>} />
              ))}

              {d.spec && !d.claude && (
                <Part open={open} onChange={change} k="length" canChange={!!act.runLength && d.runLength.ready} summary={<>
                  <span className="apg-txt">{d.runLength.words}</span>
                  {!d.runLength.ready && <span className="dp-note">Long runs aren’t set up yet: apply the migration 20270204090000_long_runs.sql.</span>}
                </>} editor={<>
                  <RunLengthEditor v={d.runLength} name={d.name} length={f.len} cap={f.lcap} onPick={(l) => set({ len: l })} onCap={(c) => set({ lcap: c })} />
                  {confirm && <div className="ro-confirm">{confirm.replace(/^Confirm first: /, "Save again to confirm: ")}</div>}
                  {foot(() => saveLength(!!confirm), confirm ? "Confirm and save" : "Save", !lengthChanged)}
                </>} />
              )}

              <Part open={open} onChange={change} k="when" summary={<>
                <div className="apg-flow">
                  <span className="chip">{whenWords}</span>
                  {d.upTo && <>{BIG_ARROW}<span className="chip hue">then {d.upTo.name} reads it</span></>}
                </div>
                {d.chains.length > 0 && <span className="apg-sub">In {d.chains.length === 1 ? "a chain" : `${d.chains.length} chains`}: {d.chains.map((c, i) => <span key={c.key}>{i > 0 && ", "}<Link href={c.href}>{c.prev ? `after ${c.prev.name}` : c.name}</Link></span>)}</span>}
                {d.upTo && d.upTo.state !== "before" && <span className="apg-sub warn">{UP_LINE[d.upTo.state](d.name, d.upTo.name)}</span>}
                {d.heads?.some((h) => h.state !== "before") && <span className="apg-sub warn">Some department reports don’t reach {d.name} in time. Change shows which.</span>}
              </>} editor={<div className="apg-ed">
                {d.chains.length > 0 && <span className="lbl">Chains {d.name} is in</span>}
                {d.chains.map((c) => (
                  <div key={c.key} className="trow">
                    <div className="trow-h"><span className="ic">{ARROW}</span>{c.prev ? `After ${c.prev.name} finishes` : `Starts ${c.name}`}<span className="dp-note">{c.name}{c.on ? "" : " (off)"}</span><Link className="ag-lnk" href={c.href}>Open</Link></div>
                    <div className="ag-chain">{c.nodes.map((n, i) => <span key={n.id} className="ag-chain-n">{i > 0 && <span className="ar" aria-hidden="true">→</span>}<span className={`nd${n.me ? " me" : ""}`}>{n.at ? `${n.name} · ${n.at}` : n.name}</span></span>)}</div>
                    {c.prev?.passAlong && <span className="ag-carry">Gets {c.prev.name}’s summary and numbers as facts.</span>}
                    {c.next?.passAlong && <span className="ag-carry">{c.next.name} gets {d.name}’s summary and numbers.</span>}
                  </div>
                ))}
                <div role="radiogroup" aria-label="Starts" className="apg-radios">
                  <label className={!f.manual ? "on" : ""}><input type="radio" name="apg-when" checked={!f.manual} onChange={() => set({ manual: false })} />On a schedule</label>
                  {!f.manual && (
                    <div className="apg-sched">
                      <div className="days">{DAY_KEYS.map((k) => <button key={k} type="button" aria-label={DAY_NAME[k]} aria-pressed={f.days.includes(k)} onClick={() => set({ days: f.days.includes(k) ? f.days.filter((x) => x !== k) : [...f.days, k] })}>{DAY_LETTER[k]}</button>)}</div>
                      <div className="row2"><label htmlFor="apg-time" className="dp-note">at</label><input type="time" id="apg-time" step={900} value={f.time} onChange={(e) => set({ time: e.target.value })} /></div>
                    </div>
                  )}
                  <label className={fol.open ? "on" : ""}><input type="radio" name="apg-when" checked={fol.open} onChange={() => setFol((x) => ({ ...x, open: true, confirm: null, after: x.after || (d.follow.find((o) => o.when)?.id ?? "") }))} />After another agent finishes</label>
                  {fol.open && (
                    <div className="apg-sched ag-follow">
                      <label htmlFor="apg-after" className="dp-note">Run {d.name} after</label>
                      <select id="apg-after" value={fol.after} onChange={(e) => setFol({ ...fol, after: e.target.value, confirm: null })}>
                        {d.follow.map((o) => <option key={o.id} value={o.id} disabled={!o.when}>{o.name}{o.when ? ` · ${o.when}` : " · no schedule yet"}</option>)}
                      </select>
                      <label className="ag-check"><input type="checkbox" checked={fol.pass} onChange={(e) => setFol({ ...fol, pass: e.target.checked, confirm: null })} />Pass its summary along</label>
                      {fol.confirm && <span className="dp-note">{fol.confirm}</span>}
                      <div className="dp-btns">
                        <button type="button" className="dp-btn dark" disabled={busy || !fol.after} onClick={() => start(async () => {
                          try {
                            const r = await act.follow(fol.after, fol.pass, !!fol.confirm);
                            if (asksConfirm(r)) { setFol({ ...fol, confirm: r.text }); return; }
                            say(r);
                            if (r.ok) { setFol({ open: false, after: "", pass: true, confirm: null }); setOpen(null); }
                          } catch (e) { fail(e); }
                        })}>{fol.confirm ? "Confirm and add" : "Add"}</button>
                      </div>
                      <span className="dp-note">It joins the chain that agent ends, as its next step. A chain holds up to 8 agents. Saves right away.</span>
                    </div>
                  )}
                  <button type="button" className="apg-radio-lnk" aria-expanded={pick} onClick={() => setPick((x) => !x)}>When something else happens</button>
                  {pick && (
                    <div className="picker">
                      <Link href={d.newChain}>When you approve a draft<small>New chain</small></Link>
                      <Link href={d.newChain}>When a live event comes in, like a new order<small>New chain</small></Link>
                      <Link href={d.newChain}>After another chain finishes<small>New chain</small></Link>
                    </div>
                  )}
                  <label className={f.manual && !fol.open ? "on" : ""}><input type="radio" name="apg-when" checked={f.manual && !fol.open} onChange={() => { set({ manual: true }); setFol((x) => ({ ...x, open: false })); }} />Only when you press Run now</label>
                </div>
                {d.upTo && (
                  <div className="trow">
                    <div className="trow-h"><span className="ic">{UP}</span>Then {d.upTo.name} reads it</div>
                    <span className="ag-carry">{d.upTo.name} reads {d.name}’s latest result with Department reports{d.upTo.when ? ` (${d.upTo.when})` : ""}.</span>
                    {d.upTo.state !== "before" && <span className="ag-carry warn">{UP_LINE[d.upTo.state](d.name, d.upTo.name)}</span>}
                    {d.upTo.fill && (f.manual || f.time >= d.upTo.fill.time) && <button type="button" className="dp-btn sm dark" style={{ alignSelf: "flex-start", marginLeft: 34 }} onClick={() => set({ manual: false, time: d.upTo!.fill!.time, days: d.upTo!.fill!.days })}>Run {d.upTo.fill.days.join("") === "12345" ? "weekdays" : "on its days"} at {t12(d.upTo.fill.time)}</button>}
                  </div>
                )}
                {d.heads && d.heads.length > 0 && (
                  <div className="ag-hand">
                    <div className="ag-hand-h">What reaches {d.name}: each head’s latest report<span className="dp-note">Read with Department reports on every run</span></div>
                    {d.heads.map((h) => (
                      <div key={h.deptId} className="ag-hrow">
                        <span className="dept">{h.deptName}</span>
                        <span className="who">{h.head ? <b>{h.head.name}</b> : <b>{h.state === "you" ? "You" : "Open seat"}</b>}<small>{HEAD_LINE[h.state](h.when, d.name)}</small></span>
                        {h.state === "before" ? <span className="st ok">Reaches {d.name}</span>
                          : h.head && h.href ? <Link className="dp-btn sm" href={h.href}>{h.state === "after" ? `Move ${h.head.name} earlier` : `Give ${h.head.name} a time`}</Link>
                          : <span className="st">No report</span>}
                      </div>
                    ))}
                  </div>
                )}
                <Link className="apg-radio-lnk" href={d.newChain}>+ New chain starting with {d.name}</Link>
                {confirm && <div className="ro-confirm">{confirm.replace(/^Confirm first: /, "Save again to confirm: ")}</div>}
                {foot(() => saveWhen(!!confirm), confirm ? "Confirm and save" : "Save", fol.open, "Times are on the quarter hour, in your business’s time zone. It also runs whenever you press Run now.")}
              </div>} />

              {operator && (
                <Part open={open} onChange={change} k="reads" summary={
                  readsOn.length || d.spec!.notionPages.length || d.spec!.readsFrom.length ? (
                    <div className="apg-list">
                      {readsOn.map((r) => <span key={r.id}><ChipMark m={r.conn ? d.marks[r.conn] : undefined} />{r.label}</span>)}
                      {d.spec!.notionPages.map((p) => <span key={p.id}><ChipMark m={d.marks.notion} />Notion · {p.label}</span>)}
                      {d.spec!.readsFrom.map((x) => <span key={x.agentId}>{x.label}</span>)}
                    </div>
                  ) : <span className="apg-txt">Nothing yet. It works only from its job.</span>
                } editor={<div className="apg-ed">
                  <div className="picker">
                    {d.reads.map((r) => <button key={r.id} type="button" disabled={!r.ready && !f.tools.includes(r.id)} aria-pressed={f.tools.includes(r.id)} onClick={() => toggleTool(r.id)}>{f.tools.includes(r.id) ? "✓ " : ""}<ChipMark m={r.conn ? d.marks[r.conn] : undefined} />{r.label}{r.why && <small>{r.why}</small>}</button>)}
                  </div>
                  <span className="lbl">Notion pages it reads</span>
                  <div className="dp-chipset">
                    {f.pages.length ? f.pages.map((p) => <span key={p.id} className="dp-chip">{p.label}<button type="button" className="rm" aria-label={`Stop reading ${p.label}`} onClick={() => set({ pages: f.pages.filter((x) => x.id !== p.id) })}>✕</button></span>) : <span className="dp-note">None yet.</span>}
                    <button type="button" className="dp-chip addtrig" aria-expanded={addPage === "read"} onClick={() => setAddPage((x) => (x === "read" ? null : "read"))}>+ Add a page link</button>
                  </div>
                  {addPage === "read" && (
                    <div className="picker ag-link">
                      <input aria-label="Notion page link" placeholder="Paste a Notion page link" value={link} onChange={(e) => setLink(e.target.value)} />
                      <input aria-label="What to call it" placeholder="What to call it" maxLength={60} value={linkLabel} onChange={(e) => setLinkLabel(e.target.value)} />
                      <button type="button" className="dp-btn" onClick={usePage}>Add</button>
                    </div>
                  )}
                  {d.others.length > 0 && <>
                    <span className="lbl">Other agents’ results it reads</span>
                    <div className="picker">
                      {d.others.map((o) => { const on = f.from.some((x) => x.agentId === o.id); return (
                        <button key={o.id} type="button" aria-pressed={on} onClick={() => set({ from: on ? f.from.filter((x) => x.agentId !== o.id) : [...f.from, { agentId: o.id, label: `${o.name}: ${o.outputName}` }].slice(0, 10) })}>{on ? "✓ " : ""}{o.name}<small>{o.outputName}</small></button>
                      ); })}
                    </div>
                  </>}
                  {foot(() => saveSpec({ tools: f.tools, notionPages: f.pages, readsFrom: f.from }), "Save as a draft", false, "Saves a draft version. It runs after one clean try and your Go live.")}
                </div>} />
              )}

              {operator && d.handOut && <HandOut v={d.handOut} name={d.name} set={act.handOut ?? null} />}
              {operator && d.askYou && <AskYou v={d.askYou} name={d.name} set={act.askYou ?? null} />}

              {operator && (
                <Part open={open} onChange={change} k="can" summary={
                  canOn.length ? (
                    <div className="apg-list">{canOn.map((c) => <span key={c.id}><ChipMark m={c.conn ? d.marks[c.conn] : undefined} />{c.label}<em>{TRUST_WORDS[d.trust[c.id] ?? "draft"]}</em></span>)}</div>
                  ) : <span className="apg-txt">Nothing yet. It only reports.</span>
                } editor={d.can.length ? <div className="apg-ed">
                  {d.canBy.shown.length > 0 && (
                    <div className="ag-tools">
                      {d.canBy.shown.map((g) => {
                        const on = g.items.filter((c) => f.tools.includes(c.id)).length;
                        return (
                          <div key={g.conn} className={`ag-tool${g.items.length > 3 ? " wide" : ""}`}>
                            <div className="ag-tool-h">{d.marks[g.conn] && <Mark m={d.marks[g.conn]} size="m" />}<div><b>{g.name}</b><small className={g.connected ? "" : "off"}>{g.connected ? "Connected" : "Not connected"}</small></div><span className="cnt">{on} of {g.items.length} on</span></div>
                            <div className="ag-acts">
                              {g.items.map((c) => {
                                const cur = pickOfTool(c.id);
                                // a store action Shopify hasn't allowed yet (Shopify connect slice 3): it opens Shopify's page for it
                                if (c.allow && cur === "off") return <a key={c.id} className="ag-act allow" href={c.allow} title="Opens Shopify to allow it."><i /><span>{c.label}<small>Allow it in Shopify, then pick Ask me or Allow</small></span></a>;
                                return (
                                  <div key={c.id} className="ag-act use">
                                    <span>{c.label}{c.why && c.why !== "Not connected" && <small>{c.why}</small>}</span>
                                    <span role="group" aria-label={c.label} className="cx-seg">
                                      {(["off", "ask", "allow"] as const).map((o) => <button key={o} type="button" aria-pressed={cur === o} disabled={busy || !act.use || (o !== "off" && cur === "off" && !c.ready) || (o === "allow" && locked && cur !== "allow")} title={!act.use ? "Only the owner sets this." : o === "allow" && locked ? `Allow opens once ${d.name} finishes training.` : undefined} onClick={() => cur !== o && pickUse(c.id, c.label, o)}>{o === "off" ? "Off" : o === "ask" ? "Ask me" : "Allow"}</button>)}
                                    </span>
                                  </div>
                                );
                              })}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                  {d.canBy.later.length > 0 && (
                    <div className="ag-later">
                      <button type="button" className="ag-later-h" aria-expanded={later} onClick={() => setLater((x) => !x)}>{d.canBy.later.length} more {d.canBy.later.length === 1 ? "tool" : "tools"}, not connected yet<span aria-hidden="true">{later ? "–" : "+"}</span></button>
                      {later && d.canBy.later.map((g) => (
                        <div key={g.conn} className="ag-lrow"><span><b>{g.name}</b> · {g.items.map((c) => c.label).join(", ")}</span><Link className="ag-lnk" href={`/connections?c=${encodeURIComponent(g.conn)}`}>Connect</Link></div>
                      ))}
                    </div>
                  )}
                  {locked && (
                    <span className="lf-lock">{d.life?.stage === "new" ? `Allow opens once ${d.name} is on duty and finishes training.` : `Allow opens once ${d.name} finishes training.`}{d.life?.stage === "training" && act.skip && <> <button type="button" className="lnk" disabled={busy} onClick={skipNow}>Skip training</button></>}</span>
                  )}
                  {useAsk && (
                    <div className="cx-confirm" role="alert">
                      <span>This {useAsk.text}</span>
                      <button type="button" className="cx-btn dark" disabled={busy} onClick={() => pickUse(useAsk.id, useAsk.label, useAsk.use, true)}>Yes, {useAsk.use === "allow" ? "Allow" : "Ask me"}</button>
                      <button type="button" className="cx-btn" disabled={busy} onClick={() => setUseAsk(null)}>Cancel</button>
                    </div>
                  )}
                  <div className="apg-foot"><span className="dp-note">{act.use ? "Each pick is live at once, the same setting as on Connections. Ask me is an approval card every time; Allow goes out after the undo window. The limits in code hold either way." : "Only the owner sets these."}</span><button type="button" className="dp-btn" onClick={() => change(null)}>Done</button></div>
                </div> : undefined} />
              )}

              {operator && d.reports.length > 0 && (
                <Part open={open} onChange={change} k="saves" summary={
                  savesOn.length ? <div className="apg-list">{savesOn.map((r) => <span key={r.id}><ChipMark m={r.conn ? d.marks[r.conn] : undefined} />{r.id === "report_notion_page" && d.spec!.reportPage ? `${d.spec!.reportPage.label} (Notion)` : r.label}</span>)}</div>
                    : <span className="apg-txt">Only its run history.</span>
                } editor={<div className="apg-ed">
                  <div className="picker">
                    {d.reports.map((r) => <button key={r.id} type="button" disabled={!r.ready && !f.tools.includes(r.id)} aria-pressed={f.tools.includes(r.id)} onClick={() => toggleTool(r.id)}>{f.tools.includes(r.id) ? "✓ " : ""}<ChipMark m={r.conn ? d.marks[r.conn] : undefined} />{r.label}{r.why && <small>{r.why}</small>}</button>)}
                    {f.tools.includes("report_notion_page") && <button type="button" onClick={() => setAddPage("report")}>Page it writes under<small>{f.reportPage?.label ?? "Pick one"}</small></button>}
                  </div>
                  {addPage === "report" && (
                    <div className="picker ag-link">
                      <input aria-label="Notion page link" placeholder="Paste a Notion page link" value={link} onChange={(e) => setLink(e.target.value)} />
                      <input aria-label="What to call it" placeholder="What to call it" maxLength={60} value={linkLabel} onChange={(e) => setLinkLabel(e.target.value)} />
                      <button type="button" className="dp-btn" onClick={usePage}>Use this page</button>
                    </div>
                  )}
                  {foot(() => saveSpec({ tools: f.tools, reportPage: f.reportPage }), "Save as a draft")}
                </div>} />
              )}

              <Part open={open} onChange={change} k="runs" summary={<>
                <span className="apg-txt">{d.claude ? "Your Claude routine" : `OPERATOR, with ${d.model ?? "no model yet"}`} · up to ${d.budget.toFixed(2)} a day</span>
                {d.claude && <span className="dp-note">{d.claude.routine.connected ? (d.claude.routine.paused ? `Paused: ${d.claude.routine.paused}` : `Connected: ${d.claude.routine.routine ?? "routine"}`) : "Not connected yet. Nothing runs until it is."}</span>}
                <span className="dp-note">${d.monthAtPace.toFixed(2)} in the last 30 days.</span>
              </>} editor={<div className="apg-ed">
                {d.spec && <>
                  <span className="lbl" id="apg-ro-l">Runs on</span>
                  <RunsOnPicker labelId="apg-ro-l" models={d.models} marks={d.marks} disabled={busy} value={choice}
                    onChange={(v) => set(v.on === "claude" ? { where: "claude" } : { where: "operator", model: v.model })} />
                  <span className="dp-note">Models run in OPERATOR, with its reads, approval cards and caps. A Claude routine runs in your Claude account.</span>
                </>}
                {sw && (
                  <div className="ro-sw">
                    <div className="ro-sw-h"><span className="ic" aria-hidden="true">{kind === "to_claude" ? "✦" : "→"}</span>{sw.title}</div>
                    <ul>
                      <li><b>Keeps</b><span>{sw.keeps}</span></li>
                      <li><b>Stops</b><span>{sw.stops}</span></li>
                      <li><b>Then</b><span>{sw.then}</span></li>
                    </ul>
                    {confirm && <div className="ro-confirm">{confirm.replace(/^Confirm first: /, "Save again to confirm: ")}</div>}
                  </div>
                )}
                {kind === "to_claude" && <div className="ro-kept"><b>Reads ({d.reads.filter((r) => r.on).length}) and Can do ({d.can.filter((c) => c.on).length})</b> are kept, so moving back later turns them on again. They aren’t used while it runs in Claude.</div>}
                {d.claude && f.where === "claude" && (
                  <>
                    <div className="ag-draft">
                      <b>{d.name} runs in Claude.</b>
                      <span>Each run, on its schedule, from a chain, an event or Run now, starts a session of your Claude routine. The session posts its result back here. What it does with its Claude connectors happens in Claude, outside OPERATOR’s approval cards and caps; its prompt asks it to send anything outward here as a proposal.</span>
                    </div>
                    <span className="lbl">Claude routine</span>
                    {d.claude.routine.connected
                      ? <span style={{ fontSize: 14 }}>{d.claude.routine.paused ? `Paused: ${d.claude.routine.paused}` : `Connected: ${d.claude.routine.routine ?? "routine"}`}</span>
                      : <span className="dp-note">Not connected yet. Nothing runs until it is.</span>}
                    <RoutineFields name={d.name} value={rt} disabled={busy} onChange={setRt} />
                    <div className="dp-btns">
                      <button type="button" className="dp-btn dark" disabled={busy || !rt.routine.trim() || !rt.token.trim()} onClick={() => go(async () => { const r = await act.routineSave(rt.routine, rt.token); if (r.ok) setRt({ routine: "", token: "" }); return r; })}>{d.claude.routine.connected ? "Replace" : "Save"}</button>
                      {d.claude.routine.connected && <button type="button" className="dp-btn" disabled={busy} onClick={() => go(act.routineRemove)}>Forget key</button>}
                    </div>
                    <CodeWork agentId={d.id} code={d.claude.code} canEdit={!!act.code && controls} disabled={busy} save={(repo, n) => act.code && go(() => act.code!(repo, n))} mark={d.marks.github} />
                  </>
                )}
                <label htmlFor="apg-budget">Daily AI budget</label>
                <div className="row2"><span>$</span><input type="number" id="apg-budget" min={0} max={d.ceiling} step={0.05} value={f.budget} onChange={(e) => set({ budget: e.target.value })} style={{ width: 110 }} /><span className="dp-note">${d.monthAtPace.toFixed(2)} in the last 30 days</span></div>
                {foot(() => saveRuns(!!confirm), confirm ? "Confirm and save" : "Save", false, switching ? "Switching where it runs takes it off duty. Only the owner can switch." : f.where === "operator" && d.spec && f.model !== d.spec.model ? "A new model saves a draft version you try, then go live." : undefined)}
              </div>} />

              <Part open={open} onChange={change} k="where" canChange={!!d.places?.length} summary={
                <span className="apg-txt">{d.deptName ? `In ${d.deptName}` : "In no department"} · reports to {d.boss ?? "no one yet"}</span>
              } editor={d.places ? <div className="apg-ed">
                <div className="ag-move">
                  <select value={mv.dept} onChange={(e) => pickDept(e.target.value)} aria-label={`Department for ${d.name}`}>
                    {d.places.map((p) => <option key={p.id} value={p.id}>{p.name}{p.id === d.deptId ? " (now)" : ""}</option>)}
                  </select>
                  <select value={mv.spot} onChange={(e) => setMv({ ...mv, spot: e.target.value })} aria-label={`Seat for ${d.name}`} disabled={!mvSpots.length}>
                    {mvSpots.length ? mvSpots.map((p) => <option key={p.seatId ?? NEW_SEAT} value={p.seatId ?? NEW_SEAT}>{p.label}</option>) : <option value="">{mv.dept === d.deptId ? "No open seat here" : "No room in this department"}</option>}
                  </select>
                </div>
                {foot(move, busy ? "Moving…" : "Move", !mv.spot, "Only where it sits changes. Its old seat closes if nothing sits under it. Owner only.")}
              </div> : undefined} />
            </div>
            <span className="apg-ver">{versionLine(d.live, d.liveSince)}{d.versions.length > 1 && <> · <button type="button" aria-expanded={versions} onClick={() => setVersions((x) => !x)}>Versions</button></>}</span>
            {versions && (
              <div className="apg-vers">
                {d.versions.map((v) => (
                  <div key={v.version} className="ag-mem"><span><b>v{v.version}</b> {v.note || "No note"} <small>{v.when}</small></span>
                    {v.active ? <small>Live</small> : d.live != null && v.version < d.live ? <button type="button" className="dp-btn sm" disabled={busy} onClick={() => start(async () => {
                      try {
                        const r = await act.goBack(v.version, false);
                        if (asksConfirm(r)) { if (window.confirm(r.text)) say(await act.goBack(v.version, true)); return; }
                        say(r);
                      } catch (e) { fail(e); }
                    })}>Go back</button> : null}
                  </div>
                ))}
              </div>
            )}
          </div>
        </section>
      </div>

      <div className="apg-runbar"><button type="button" disabled={busy || !controls} onClick={runNow}>{runWord}</button></div>
      <div className={`apg-toast${toast ? " on" : ""}`} role="status">{toast}</div>
    </div>
  );
}
