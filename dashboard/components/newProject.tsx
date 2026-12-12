"use client";
// New project (docs/projects.md, decided 2026-12-11, slices 1 and 2), ported from the approved mockup: three steps in the
// setup look. Number: pick one of the business's numbers, Hit a number or push it, the date and the budget; code writes the
// name and the pace as you go (core/project-metric-rules.ts). Next saves the project in Planning (planProject) and the head
// code picked (the one whose department reads the number, else the chief of staff) drafts the opening plan in one short
// run; the Plan step polls planStatus every 2 seconds while it drafts, then shows the steps with each one's why, to edit,
// reorder, remove or add to. Ask another head drafts again (at most twice a project). Where no plan can be drafted (real
// runs or the business off, the head off duty) the owner adds the steps. Start: Watch or Ask me and how it runs.
// "No number fits?" describes the finish line in words instead. A pick with no saved value asks for one live (numberNow),
// in a transition; Start project is one server action that returns the project's address, which the page follows.
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState, useTransition } from "react";
import { Toast } from "@/dashboard/components/client";
import type { ActionResult } from "@/dashboard/actions";
import { Mark } from "@/dashboard/components/mark";
import type { NewProjectView, PickGroup, PickRow } from "@/dashboard/projects";
import { addHireToPlan, discardProjectDraft, newProject, numberNow, planProject, planStatus } from "@/dashboard/projectActions";
import type { HireView } from "@/core/projects";
import { AIM_NAMES, AIM_WHAT, flowLines, lateRate, metricPace, metricTitle, startTargetFor, startsAtOnce, type Aim } from "@/core/project-metric-rules";
import { fmt } from "@/core/goal-rules";
import { NEW_PROJECT_HREF, PROJECT_CAPS, TEMPLATE_CAPS, daysBetween, shortDay } from "@/core/project-rules";
import { proposedWords } from "@/core/project-plan-rules";
import { HIRE_WHO, hireNote } from "@/core/project-hire-rules";

type Step = 1 | 2 | 3;
type Res = { ok: boolean; text: string; href?: string };
interface PlanStep { id: number; title: string; who: string; why: string | null }
/** Where the head's opening plan stands on the Plan step. */
type Drafting = { state: "idle" } | { state: "drafting" } | { state: "ready"; cost: number } | { state: "manual"; why: string };
const POLL_MS = 2000, POLL_MAX = 90;
type Status = { state: string; tasks: { title: string; agentId: string; why: string | null }[]; cost: number } | null | undefined;
const stepsOf = (tasks: NonNullable<Status>["tasks"]) => tasks.map((t, i) => ({ id: Date.now() + i, title: t.title, who: t.agentId, why: t.why }));
function draftingOf(st: Status, owner: string): Drafting {
  if (!st) return { state: "idle" };
  if (st.state === "queued" || st.state === "running") return { state: "drafting" };
  if (st.state === "ready") return { state: "ready", cost: st.cost };
  if (st.state === "empty") return { state: "manual", why: `${owner} drafted no steps. Add them yourself.` };
  if (st.state === "failed") return { state: "manual", why: `${owner} couldn’t finish the plan. Add the steps yourself, or ask another head.` };
  return { state: "idle" };
}

// where the soft light sits behind each step, as on setup
const LIGHT: Record<Step, [string, string]> = { 1: ["translate(0,0)", "translate(0,0)"], 2: ["translate(30vw,-8vh) scale(1.1)", "translate(-30vw,-10vh)"], 3: ["translate(40vw,14vh) scale(1.2)", "translate(-36vw,-18vh) scale(1.15)"] };
const STEPS = ["Number", "Plan", "Start"] as const;
const TINTS = [["#EFE9FB", "#5B3FA8"], ["#FDEBDD", "#B4531C"], ["#E3F5EC", "#2C8259"], ["#E6EEFD", "#2F5BB7"], ["#FFF1DC", "#8A5A00"], ["#FCE7EF", "#A23B66"]] as const;
const money = (raw: string) => { const n = Number(raw.replace(/[$,\s]/g, "")); return Number.isFinite(n) ? `$${n.toFixed(2)}` : raw; };

const Up = () => <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" aria-hidden="true"><path d="M6 15l6-6 6 6" /></svg>;
const X = () => <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18" /></svg>;

function GroupMark({ g, small }: { g: Pick<PickGroup, "mark" | "init">; small?: boolean }) {
  return g.mark ? <Mark m={g.mark} size={small ? "s" : "m"} /> : <span aria-hidden="true" className={`np-mk${small ? " s" : ""}`}>{g.init}</span>;
}

export function NewProject({ v, useDraft }: { v: NewProjectView; useDraft: boolean }) {
  const router = useRouter();
  const draft = useDraft ? v.draft : null;
  const re = v.resume;
  const rows = useMemo(() => v.groups.flatMap((g) => g.rows.map((r) => ({ g, r }))), [v.groups]);
  const first = rows[0] ?? null;
  const reMetric = re?.metric && rows.some((x) => x.r.key === re.metric?.key) ? re.metric : null;
  const [step, setStep] = useState<Step>(re ? 2 : 1);
  const [words, setWords] = useState(re ? !reMetric : !!draft || !first);
  const [key, setKey] = useState<string | null>(reMetric?.key ?? first?.r.key ?? null);
  const [aim, setAim] = useState<"reach" | "opt">(reMetric?.aim ?? "reach");
  const [values, setValues] = useState<Record<string, number | null>>({});
  const [targets, setTargets] = useState<Record<string, string>>(reMetric?.target ? { [reMetric.key]: reMetric.target } : {});
  const [due, setDue] = useState(re?.due ?? draft?.due ?? first?.r.due ?? "");
  const [budget, setBudget] = useState(money(String(re?.budget ?? draft?.budget ?? v.budgetStart)));
  const [title, setTitle] = useState(re && !reMetric ? re.title : draft?.title ?? "");
  const [doneWhen, setDoneWhen] = useState(re && !reMetric ? re.doneWhen : draft?.doneWhen ?? "");
  const startOwner = re?.owner ?? draft?.owner ?? (draft || !first ? v.wordsOwner : first.g.owner) ?? v.owners[0]?.id ?? "";
  const [owner, setOwner] = useState(startOwner);
  const reachOf = (o: string) => v.owners.find((x) => x.id === o)?.reachIds ?? [o];
  const place = (who: string | null, o: string) => (who && reachOf(o).includes(who) ? who : o);
  const [steps, setSteps] = useState<PlanStep[]>(() => re?.status?.state === "ready" ? stepsOf(re.status.tasks) : (draft?.tasks ?? []).slice(0, TEMPLATE_CAPS.tasks).map((t, i) => ({ id: i + 1, title: t.title, who: place(t.who, startOwner), why: null })));
  // the project saved in Planning (slice 2) and its head's opening plan
  const [projectId, setProjectId] = useState<string | null>(re?.id ?? null);
  const [drafting, setDrafting] = useState<Drafting>(() => draftingOf(re?.status, v.agents[startOwner]?.name ?? "The head"));
  const [byAgent, setByAgent] = useState(re?.status?.state === "ready");
  // slice 3: the head's suggested hire, shown as a dashed card until Add to plan (its hire card) or Not now
  const [hire, setHire] = useState<HireView | null>(re?.status?.hire ?? null);
  const [asking, setAsking] = useState(false);
  const [template, setTemplate] = useState("");
  const [mode, setMode] = useState<"watch" | "ask">("ask");
  const [reading, startReading] = useTransition();
  const [busy, startBusy] = useTransition();
  const [toast, setToast] = useState<ActionResult | null>(null);

  const cur = rows.find((x) => x.r.key === key) ?? null;
  const r: PickRow | null = cur?.r ?? null;
  const value = r ? (r.key in values ? values[r.key] : r.value) : null;
  const realAim: Aim = aim === "reach" ? "reach" : r?.aim ?? "up";
  const target = r ? targets[r.key] ?? (r.target != null ? String(r.target) : value != null ? String(startTargetFor(r.unit, value, r.aim) ?? "") : "") : "";
  const tNum = Number(target.replace(/[$,\s]/g, ""));
  const pseudo = r ? { label: r.label, unit: r.unit, aim: realAim, target: realAim === "reach" && target && Number.isFinite(tNum) ? tNum : null, start: value ?? 0, month: r.month } : null;
  const name = words ? title.trim() || "Your project" : pseudo && due ? metricTitle(pseudo, due) : r?.label ?? "";
  const pace = !words && pseudo && due && value != null ? metricPace(pseudo, v.today, due) : !words && r ? "Code reads it when you start." : "";
  const ownerName = v.agents[owner]?.name ?? "The owner agent";
  const ownerWhy = words ? v.wordsWhy : cur?.g.owner === owner ? cur.g.ownerWhy : "";
  const ownerRole = v.owners.find((o) => o.id === owner)?.label.split(" · ")[1] ?? "";
  const reach = reachOf(owner);
  const team = reach.map((id) => v.agents[id]).filter(Boolean);
  // a step for the suggested hire never starts at once: it waits until the hire is on duty
  const atOnce = startsAtOnce(mode, steps.filter((s) => s.title.trim() && s.who !== HIRE_WHO).length);
  const days = due ? Math.max(0, daysBetween(v.today, due)) : null;

  const pick = (k: string) => {
    setKey(k);
    const row = rows.find((x) => x.r.key === k)?.r;
    if (!row) return;
    setDue((d) => (row.month ? (d && d.slice(0, 7) === v.today.slice(0, 7) ? d : row.due) : d || row.due));
    const g = rows.find((x) => x.r.key === k)?.g;
    if (g?.owner && !draft && !projectId) changeOwner(g.owner);
    if (row.value == null && !(k in values)) startReading(async () => {
      const got = await numberNow(k);
      setValues((m) => ({ ...m, [k]: got.ok ? got.value : null }));
      if (!got.ok) setToast({ ok: false, text: got.text });
    });
  };
  function changeOwner(o: string) {
    setOwner(o);
    setSteps((ss) => ss.map((s) => ({ ...s, who: place(s.who, o) })));
  }
  const applyTemplate = (id: string) => {
    setTemplate(id);
    const t = v.templates.find((x) => x.id === id);
    if (!t) return;
    const o = t.owner ?? owner;
    if (t.owner && !projectId) setOwner(t.owner);
    setByAgent(false);
    setSteps(t.tasks.slice(0, TEMPLATE_CAPS.tasks).map((x, i) => ({ id: Date.now() + i, title: x.title, who: place(x.who, projectId ? owner : o), why: null })));
  };
  const addStep = () => setSteps((ss) => (ss.length >= TEMPLATE_CAPS.tasks ? ss : [...ss, { id: Date.now(), title: "", who: owner, why: null }]));
  const moveUp = (i: number) => setSteps((ss) => { if (i === 0) return ss; const o = [...ss]; [o[i - 1], o[i]] = [o[i], o[i - 1]]; return o; });
  const drop = (i: number) => setSteps((ss) => ss.filter((_, k) => k !== i));
  const edit = (i: number, patch: Partial<PlanStep>) => setSteps((ss) => ss.map((s, k) => (k === i ? { ...s, ...patch } : s)));

  const canNext1 = words ? !!title.trim() && !!doneWhen.trim() : !!r && !!due && (realAim !== "reach" || !!target);
  const fields = (o: string) => ({
    projectId: projectId ?? undefined, metric: words || !r ? null : { key: r.key, aim: realAim, target },
    title: words ? title : undefined, doneWhen: words ? doneWhen : undefined, due, budget, owner: o, mode, steps: [], fromDraft: !!draft,
  });
  // Next on the Number step: saved in Planning, and the head drafts the plan unless a draft brought its own steps
  const toPlan = (o: string) => startBusy(async () => {
    const res = await planProject({ ...fields(o), draft: !(draft && draft.tasks.length) });
    if (!res.ok) { setToast({ ok: false, text: res.text }); return; }
    if (res.projectId) setProjectId(res.projectId);
    if (res.drafting) { setDrafting({ state: "drafting" }); setByAgent(true); }
    else if (res.why || res.missing) setDrafting((d) => (d.state === "ready" ? d : { state: "manual", why: res.why ?? res.text }));
    setAsking(false);
    setStep(2);
  });
  const askAnother = (o: string) => { changeOwner(o); toPlan(o); };
  // while the head drafts: ask where it stands every 2 seconds, then fill the steps in
  useEffect(() => {
    if (drafting.state !== "drafting" || !projectId) return;
    let tries = 0, gone = false, t: ReturnType<typeof setTimeout>;
    const tick = async () => {
      const st = await planStatus(projectId).catch(() => null);
      if (gone) return;
      const d = st?.ok ? draftingOf({ state: st.state ?? "", tasks: st.tasks ?? [], cost: st.cost ?? 0 }, ownerName) : { state: "idle" as const };
      if (d.state === "drafting" && ++tries < POLL_MAX) { t = setTimeout(tick, POLL_MS); return; }
      if (d.state === "ready" && st?.tasks) { setSteps(stepsOf(st.tasks)); setHire(st.hire ?? null); }
      setDrafting(d.state === "drafting" || d.state === "idle" ? { state: "manual", why: `${ownerName} is taking longer than usual. Add the steps yourself, or come back from Projects.` } : d);
    };
    t = setTimeout(tick, POLL_MS);
    return () => { gone = true; clearTimeout(t); };
  }, [drafting.state, projectId, ownerName]);

  const start = () => startBusy(async () => {
    const res: Res = await newProject({
      projectId: projectId ?? undefined, byAgent: byAgent && drafting.state === "ready",
      metric: words || !r ? null : { key: r.key, aim: realAim, target },
      title: words ? title : undefined, doneWhen: words ? doneWhen : undefined,
      due, budget, owner, mode, steps: steps.filter((s) => s.title.trim()).map((s) => ({ title: s.title, who: s.who })),
      template: template || undefined, fromDraft: !!draft,
    });
    if (res.ok && res.href) { router.push(res.href); return; }
    setToast({ ok: res.ok, text: res.text });
  });
  // Add to plan files the normal hire card (it hires no one); Not now gives its steps to the owner agent
  const addHire = () => projectId && startBusy(async () => {
    const res = await addHireToPlan(projectId);
    setToast({ ok: res.ok, text: res.text });
    const id = res.ok && res.href ? res.href.split("/").pop() ?? null : null;
    if (id) setHire((h) => (h ? { ...h, proposalId: id } : h));
  });
  const notNow = () => {
    setSteps((ss) => ss.map((s) => (s.who === HIRE_WHO ? { ...s, who: owner } : s)));
    setHire(null);
  };
  const hireSteps = steps.flatMap((s, i) => (s.who === HIRE_WHO ? [i + 1] : []));
  const hireCard = (cls: string) => hire && (
    <div className={`np-hire ${cls}`}>
      <span className="np-lab">{ownerName} suggests a hire</span>
      <span className="np-hr">
        <span className="np-av np-wide" style={{ background: TINTS[4][0], color: TINTS[4][1] }}>+</span>
        <span className="np-mt"><b>{hire.name}, {hire.title}</b><span className="np-wide">From the {hire.packName} pack{hire.reads.length ? ` · reads ${hire.reads.join(", ")}` : ""}</span></span>
      </span>
      <span className="np-hn">{hireNote(hire.why, hireSteps)}</span>
      <span className="np-row">
        {hire.proposalId
          ? <Link className="np-sel np-hb" href={`/proposals/${hire.proposalId}`}>Open the hire card</Link>
          : <button type="button" className="np-sel np-hb" disabled={busy || !projectId} onClick={addHire}>Add to plan</button>}
        {!hire.proposalId && <button type="button" className="ob-link np-ask" disabled={busy} onClick={notNow}>Not now</button>}
      </span>
    </div>
  );
  const discard = () => startBusy(async () => { const res = await discardProjectDraft(); if (res.ok) router.push(NEW_PROJECT_HREF); else setToast(res); });

  const planning = step === 2 && drafting.state === "drafting";
  const nextLabel = step === 1 ? (busy ? "Saving…" : `Next: ${ownerName} plans it`) : step === 2 ? (planning ? "Planning…" : "Next: how it will run") : busy ? "Starting…" : "Start project";
  const onNext = () => (step === 3 ? start() : step === 1 ? toPlan(owner) : setStep(3));
  const nextOff = busy || planning || (step === 1 && !canNext1) || (step === 3 && !owner);
  const others = v.owners.filter((o) => o.id !== owner);

  const header = (
    <>
      {LIGHT[step].map((t, i) => <div key={i} aria-hidden className={`wg-blob b${i}`} style={{ transform: t }} />)}
      <div aria-hidden className="wg-blob b2" />
      <header className="wg-top np-top">
        <span className="ob-brand"><span className="ob-mark">O</span><span className="wg-name">New project</span></span>
        <ol aria-label="New project progress" className="wg-steps">
          {STEPS.map((s, i) => <li key={s} aria-current={i + 1 === step ? "step" : undefined} className={i + 1 < step ? "done" : i + 1 === step ? "now" : ""}><i aria-hidden />{s}</li>)}
        </ol>
        <span className="ob-of" aria-hidden><i />{step} of 3</span>
        <Link href="/projects" className="np-close" aria-label="Close"><span className="wide-only">Close </span><span aria-hidden="true">×</span></Link>
      </header>
      <div aria-hidden className="wg-line"><i style={{ width: `${Math.round((step * 100) / 3)}%` }} /></div>
    </>
  );

  return (
    <div className="wg np">
      {header}
      <main className="wg-main np-main">
        {step === 1 && (
          <>
            <div className="np-head">
              <span className="wg-eyebrow">Step 1 of 3</span>
              <h1 className="ob-h2">{words ? "What should this project get done?" : "Which number should move?"}</h1>
              <p className="ob-sub">{words ? "Say the finish line in a sentence. Your team plans how to get there." : "Pick a number from your tools. Your team plans how to move it."}</p>
            </div>
            <div className="np-pick">
              {words ? (
                <div className="wg-glass np-card np-list np-words">
                  {draft && <span className="np-note">A draft from {draft.from}. Nothing starts until you start it.</span>}
                  <label className="np-f">Name<input className="np-in" value={title} maxLength={PROJECT_CAPS.titleChars} onChange={(e) => setTitle(e.target.value)} placeholder="Holiday gift guide" /></label>
                  <label className="np-f">Done when<textarea className="np-in np-ta" value={doneWhen} maxLength={PROJECT_CAPS.doneWhenChars} onChange={(e) => setDoneWhen(e.target.value)} placeholder="The gift guide is live on the store and emailed to the list." /></label>
                  <span className="np-row">
                    {first && <button type="button" className="ob-link" onClick={() => setWords(false)}>Pick a number instead</button>}
                    {draft && <button type="button" className="ob-link" disabled={busy} onClick={discard}>Discard the draft</button>}
                  </span>
                </div>
              ) : (
                <div className="wg-glass np-card np-list" role="radiogroup" aria-label="Numbers">
                  {v.groups.map((g) => (
                    <div key={g.id} className="np-group">
                      <span className="np-gh"><GroupMark g={g} />{g.name}<span className="np-gn">{g.note}</span></span>
                      <div className="np-grid">
                        {g.rows.map((x) => (
                          <button key={x.key} type="button" role="radio" aria-checked={x.key === key} className={`np-pickrow${x.key === key ? " on" : ""}`} onClick={() => pick(x.key)}>
                            <span className="np-pm"><GroupMark g={g} small /></span>
                            <span className="np-pt"><b>{x.label}</b><span>{x.sub}</span></span>
                            <span className="np-pv">{x.key in values ? (values[x.key] == null ? "—" : fmt(values[x.key] as number, x.unit)) : x.valueText}</span>
                          </button>
                        ))}
                      </div>
                    </div>
                  ))}
                  <button type="button" className="ob-link np-alt" onClick={() => setWords(true)}>No number fits? Describe the finish line in words</button>
                </div>
              )}
              <div className="wg-glass np-card np-side">
                {!words && r && (
                  <>
                    <span className="np-lab np-wide">{r.label} · now</span>
                    <span className="np-now np-wide"><span className="np-big">{reading && value == null ? <span className="wg-dots" aria-label="Reading"><i /><i /><i /></span> : value == null ? "—" : fmt(value, r.unit)}</span><span className="np-trend">{r.month && value != null && Number(v.today.slice(8, 10)) > 1 ? `about ${lateRate(value, Number(v.today.slice(8, 10)), r.unit)} a day lately` : r.sub}</span></span>
                    <div className="np-aims">
                      {(["reach", "opt"] as const).map((a) => (
                        <button key={a} type="button" aria-pressed={aim === a} className={`np-pickrow np-aim${aim === a ? " on" : ""}`} onClick={() => setAim(a)}>
                          <b>{a === "reach" ? AIM_NAMES.reach : AIM_NAMES[r.aim]}</b><span className="np-wide">{a === "reach" ? AIM_WHAT.reach : AIM_WHAT[r.aim]}</span>
                        </button>
                      ))}
                    </div>
                  </>
                )}
                <div className="np-fields">
                  {!words && aim === "reach" && <label className="np-f">Target<input className="np-in" inputMode="decimal" value={target} onChange={(e) => r && setTargets((m) => ({ ...m, [r.key]: e.target.value }))} /></label>}
                  <label className="np-f">By<input className="np-in" type="date" min={v.today} value={due} onChange={(e) => setDue(e.target.value)} /></label>
                  <label className="np-f np-bud">Budget<input className="np-in" inputMode="decimal" value={budget} onChange={(e) => setBudget(e.target.value)} onBlur={() => setBudget(money(budget))} /></label>
                </div>
                {!words && r && <div className="np-title"><b>{name}</b><span>{pace}</span></div>}
                <button type="button" className="ob-btn wide np-wide" disabled={nextOff} onClick={onNext}>{nextLabel}</button>
              </div>
            </div>
          </>
        )}

        {step === 2 && (
          <>
            <div className="np-head">
              <span className="wg-eyebrow">Step 2 of 3</span>
              <h1 className="ob-h2">{ownerName}’s plan<span className="np-wide"> to get there</span></h1>
              <p className="ob-sub">{name}. Change anything before it starts.</p>
              <span className="np-note np-phone">{name}</span>
            </div>
            {drafting.state === "drafting" ? (
              <div className="wg-glass np-card np-drafting" aria-live="polite">
                <span className="np-av np-dav" style={{ background: TINTS[(v.agents[owner]?.tint ?? 0) % TINTS.length][0], color: TINTS[(v.agents[owner]?.tint ?? 0) % TINTS.length][1] }}>{v.agents[owner]?.init ?? "?"}</span>
                <b>{ownerName}{ownerRole && <span className="np-wide">, {ownerRole},</span>} is planning</b>
                <span className="wg-dots" aria-label="Working"><i /><i /><i /></span>
                <span className="np-note">{ownerWhy ? `${ownerWhy} ` : ""}One short run, at most ${PROJECT_CAPS.checkinUsd.toFixed(2)} from the budget.</span>
              </div>
            ) : (
              <>
                <div className="np-plan">
                  <div className="np-steps">
                    {drafting.state === "ready" && byAgent ? (
                      <div className="np-row np-proposed">
                        <span className="np-chip np-by">{proposedWords(ownerName, drafting.cost)}</span>
                        <span className="np-note np-wide">{ownerName}’s words. Code checked each step against the org chart.</span>
                        <span className="np-sp" />
                        {others.length > 0 && !asking && <button type="button" className="ob-link np-ask" disabled={busy} onClick={() => setAsking(true)}>Ask another head</button>}
                        {asking && (
                          <select className="np-sel" value="" disabled={busy} onChange={(e) => e.target.value && askAnother(e.target.value)} aria-label="Ask another head">
                            <option value="">Ask…</option>
                            {others.map((o) => <option key={o.id} value={o.id}>{o.label}</option>)}
                          </select>
                        )}
                      </div>
                    ) : (
                      <div className="np-row np-planbar">
                        <span className="np-note">{drafting.state === "manual" ? drafting.why : `${ownerName} owns it. ${v.owners.find((o) => o.id === owner)?.reach ?? ""}`}</span>
                        <span className="np-sp" />
                        {others.length > 0 && (
                          <select className="np-sel" value="" disabled={busy} onChange={(e) => e.target.value && (projectId ? askAnother(e.target.value) : changeOwner(e.target.value))} aria-label="Ask another head">
                            <option value="">Ask another head…</option>
                            {others.map((o) => <option key={o.id} value={o.id}>{o.label}</option>)}
                          </select>
                        )}
                        {v.templates.length > 0 && (
                          <select className="np-sel" value={template} onChange={(e) => applyTemplate(e.target.value)} aria-label="Start from a template">
                            <option value="">Start from a template…</option>
                            {v.templates.map((t) => <option key={t.id} value={t.id}>{t.label}</option>)}
                          </select>
                        )}
                      </div>
                    )}
                    {steps.map((s, i) => {
                      const forHire = s.who === HIRE_WHO && !!hire;
                      const a = forHire ? null : v.agents[s.who];
                      const [bg, fg] = TINTS[forHire ? 4 : (a?.tint ?? 0) % TINTS.length];
                      const now = mode === "ask" && !forHire && steps.slice(0, i).filter((x) => x.who !== HIRE_WHO).length < atOnce;
                      return (
                        <div key={s.id} className="np-step">
                          <div className="np-rail"><span className="np-n">{i + 1}</span><span className="np-l" style={{ opacity: i === steps.length - 1 ? 0 : 1 }} /></div>
                          <div className="np-sc">
                            <div className="np-row">
                              <span className="np-av" style={{ background: bg, color: fg }}>{forHire ? hire.name[0] : a?.init ?? "?"}</span>
                              <select className="np-sel" value={s.who} onChange={(e) => edit(i, { who: e.target.value })} aria-label={`Who does step ${i + 1}`}>
                                {reach.map((id) => <option key={id} value={id}>{v.agents[id]?.name ?? id}</option>)}
                                {hire && <option value={HIRE_WHO}>{hire.name} (new hire)</option>}
                              </select>
                              <span className="np-sp" />
                              {a && <span className={`np-chip np-act ${a.act.tone} np-wide`}>{a.act.text}</span>}
                              <span className={`np-chip ${now ? "go" : "wait"}`}>{now ? "Starts at once" : forHire ? "Waits for the hire" : "Waits"}</span>
                              <button type="button" className="np-ib np-wide" aria-label={`Move step ${i + 1} up`} disabled={i === 0} onClick={() => moveUp(i)}><Up /></button>
                              <button type="button" className="np-ib" aria-label={`Remove step ${i + 1}`} onClick={() => drop(i)}><X /></button>
                            </div>
                            <textarea className="np-stitle" rows={s.title.length > 44 ? 2 : 1} value={s.title} maxLength={PROJECT_CAPS.taskChars} placeholder="What this step does" aria-label={`Step ${i + 1}`} onChange={(e) => edit(i, { title: e.target.value.replace(/\n/g, " ") })} />
                            {s.why && <span className="np-why"><span>Why:</span> {s.why}</span>}
                            {a && <span className="np-phone"><span className={`np-chip np-act ${a.act.tone}`}>{a.act.text}</span></span>}
                          </div>
                        </div>
                      );
                    })}
                    {!steps.length && <span className="np-empty">No steps yet. Add the first one{v.templates.length ? ", or start from a template" : ""}. You can also add steps later from the board.</span>}
                    {hireCard("np-phone")}
                    <div className="np-row"><span className="np-railsp" /><button type="button" className="np-add" disabled={steps.length >= TEMPLATE_CAPS.tasks} onClick={addStep}>+ Add a step</button></div>
                  </div>
                  <aside className="np-aside">
                    <div className="wg-glass np-card np-team">
                      <span className="np-lab">Agents on this plan</span>
                      {team.map((a, i) => {
                        const n = steps.filter((s) => s.who === a.id && s.title.trim()).length;
                        const [bg, fg] = TINTS[a.tint % TINTS.length];
                        return (
                          <div key={a.id} className={`np-mate${i ? " bt" : ""}`}>
                            <span className="np-av" style={{ background: bg, color: fg }}>{a.init}</span>
                            <span className="np-mt"><span className="np-mr"><b>{a.name}</b><span>{n} {n === 1 ? "step" : "steps"}</span></span><span>Reads {a.reads}</span><span className="np-can">{a.can} · {a.cost}</span></span>
                          </div>
                        );
                      })}
                    </div>
                    {hireCard("np-wide")}
                  </aside>
                </div>
                <div className="np-foot np-wide">
                  <button type="button" className="ob-btn np-w" disabled={nextOff} onClick={onNext}>{nextLabel}</button>
                  <button type="button" className="ob-link" onClick={() => setStep(1)}>Back</button>
                </div>
              </>
            )}
          </>
        )}

        {step === 3 && (
          <>
            <div className="np-head">
              <span className="wg-eyebrow">Step 3 of 3</span>
              <h1 className="ob-h2">How it will run</h1>
              <p className="ob-sub">Nothing runs until you tap Start.</p>
            </div>
            <div className="wg-glass np-card np-run">
              <div className="np-track">
                {!words && cur ? <GroupMark g={cur.g} /> : <span aria-hidden="true" className="np-mk">✓</span>}
                <span className="np-tt"><b>{name}</b><span>{words ? doneWhen : `Read from ${cur?.g.name ?? "your tools"} every morning. The project’s light follows the pace.`}</span></span>
                {!words && r && <span className="np-tv np-wide"><b>{value == null ? "—" : fmt(value, r.unit)}</b><span>now</span></span>}
              </div>
              <div className="np-modes" role="radiogroup" aria-label="How it starts">
                {([["watch", "Watch", "You start each step by hand from the board."], ["ask", "Ask me", atOnce ? `${atOnce === 1 ? "Step 1 starts" : `Steps 1 to ${atOnce} start`} now. Each morning ${ownerName} checks ${words ? "the board" : "the number"}, plans what’s next, and you tap Go.` : `Each morning ${ownerName} checks ${words ? "the board" : "the number"}, plans what’s next, and you tap Go.`]] as const).map(([id, n, what]) => (
                  <button key={id} type="button" role="radio" aria-checked={mode === id} className={`np-pickrow np-mode${mode === id ? " on" : ""}`} onClick={() => setMode(id)}>
                    <span className="np-radio"><i /></span>
                    <span className="np-mw"><b>{n}</b><span>{what}</span></span>
                  </button>
                ))}
              </div>
              <span className="np-note np-gonote">Go, where {ownerName} starts steps itself, is switched on later from the project, with a confirm.</span>
              <div className="np-flow">
                {flowLines(mode, ownerName, steps.filter((s) => s.title.trim()).length).map((f, i) => (
                  <div key={f.when} className={`np-fl${i ? " bt" : ""}`}><span className="np-fw">{words && f.when === "8 AM daily" ? "Each morning" : f.when}</span><span>{words && f.when === "8 AM daily" ? (mode === "ask" ? `${ownerName} checks the board and plans next steps; you tap Go.` : "Nothing starts on its own.") : f.what}</span></div>
                ))}
              </div>
              <div className="np-tot np-wide">
                <div><b>{steps.filter((s) => s.title.trim()).length}</b><span>steps, {new Set(steps.filter((s) => s.title.trim()).map((s) => s.who)).size} {new Set(steps.filter((s) => s.title.trim()).map((s) => s.who)).size === 1 ? "agent" : "agents"}</span></div>
                <div><b>{money(budget)}</b><span>budget, the most it spends</span></div>
                <div><b>{due ? shortDay(due) : "—"}</b><span>{days == null ? "no date" : days === 0 ? "today" : `${days} ${days === 1 ? "day" : "days"}`}</span></div>
              </div>
              <div className="np-foot np-wide">
                <button type="button" className="ob-btn np-w" disabled={nextOff} onClick={onNext}>{nextLabel}</button>
                <button type="button" className="ob-link" onClick={() => setStep(2)}>Back</button>
              </div>
            </div>
          </>
        )}
      </main>
      <div className="np-bar np-phone">
        <button type="button" className="ob-btn wide" disabled={nextOff} onClick={onNext}>{nextLabel}</button>
        {step > 1 && <button type="button" className="ob-link" onClick={() => setStep((s) => (s - 1) as Step)}>Back</button>}
      </div>
      <Toast t={toast} onDone={() => setToast(null)} />
    </div>
  );
}
