"use client";
// First-run setup's client parts (docs/setup.md, task-first onboarding slice 3), ported from the approved mockup
// (Welcome, Pick your tasks, First run): the Welcome form, the task picker with Your crew so far, and First run's
// pick. Picking runs in the browser; each button calls one server action, which revalidates /start (never a
// second render from the browser, docs/speed.md).
import type { MarkData } from "@/core/connection-marks";
import { Mark } from "./mark";
import { useEffect, useRef, useState, useTransition } from "react";
import type { ActionResult } from "@/dashboard/actions";
import { agentsWord, crewSummary, deptsWord, type TaskGroup } from "@/core/crew-rules";
import { Toast } from "./client";

const Check = ({ size = 14, color = "#fff", w = 3 }: { size?: number; color?: string; w?: number }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth={w} aria-hidden="true"><path d="M5 12l5 5 9-10" /></svg>
);

/**
 * Welcome: the business name and website, then Connect Shopify (its steps open in the card) or Skip for now. Both
 * ways save the two fields and go on; once Shopify is connected the button says so.
 */
export function WelcomeForm({ name, site, connected, shopify, snapshot, owner, save, shopMark = null }: {
  name: string; site: string; connected: boolean; shopify: React.ReactNode; snapshot: React.ReactNode; owner: boolean;
  /** Shopify's mark, from the server (connection icons slice 3). */
  shopMark?: MarkData | null;
  save: (name: string, site: string, tz: string) => Promise<ActionResult>;
}) {
  const [n, setN] = useState(name), [w, setW] = useState(site);
  const [open, setOpen] = useState(false);
  const [t, setT] = useState<ActionResult | null>(null);
  const [busy, start] = useTransition();
  const go = () => start(async () => {
    const tz = (() => { try { return Intl.DateTimeFormat().resolvedOptions().timeZone; } catch { return ""; } })();
    const r = await save(n, w, tz);
    if (!r.ok) setT(r); else window.scrollTo({ top: 0 });
  });
  return (
    <section className="wg-glass ob-welcome wg-enter" aria-labelledby="welcome-h">
      <div className="wg-eyebrow">Welcome</div>
      <h1 id="welcome-h" className="ob-h1">Hand your store&apos;s chores to agents.</h1>
      <p className="ob-lede">Pick the jobs you do every week. Each one becomes an agent that does it for you, and nothing goes out to a customer until you approve it.</p>
      <div className="ob-three">
        <div><b>1. Pick chores</b><span>From a list of common store jobs</span></div>
        <div><b>2. See one run</b><span>On your real store, in minutes</span></div>
        <div><b>3. You approve</b><span>Every refund, email and change</span></div>
      </div>
      <div className="ob-fields">
        <label>Business name<input className="ob-in" value={n} maxLength={80} onChange={(e) => setN(e.target.value)} autoComplete="organization" /></label>
        <label>Website<input className="ob-in" value={w} maxLength={200} onChange={(e) => setW(e.target.value)} placeholder="your-store.com" inputMode="url" autoComplete="url" /></label>
      </div>
      {connected ? (
        <div className="stack" style={{ gap: 10 }}>
          <span className="ob-ok">{shopMark ? <Mark m={shopMark} size="s" /> : <Check color="currentColor" w={2.4} />}Shopify connected.</span>
          {snapshot}
        </div>
      ) : open ? <div className="ob-connect">{shopify}</div> : null}
      {owner ? (
        <div className="ob-go">
          {connected ? (
            <button type="button" className="ob-btn" disabled={busy} onClick={go}>{busy ? "Saving…" : "Pick your tasks"}</button>
          ) : (
            <>
              <button type="button" className="ob-btn" aria-expanded={open} onClick={() => setOpen((o) => !o)}>
                {shopMark && <span className="btn-mk"><Mark m={shopMark} size="s" /></span>}Connect Shopify
              </button>
              <button type="button" className="ob-link" disabled={busy} onClick={go}>{busy ? "Saving…" : "Skip for now"}</button>
            </>
          )}
        </div>
      ) : <span className="sub">An owner of this business sets it up.</span>}
      <p className="ob-foot">Reads orders, products and stock. Changes only what you approve, one card at a time.</p>
      <Toast t={t} onDone={() => setT(null)} />
    </section>
  );
}

/** Pick your tasks: the list by department, Coming soon, and Your crew so far beside it (a bar at the bottom on a phone). */
/** "Needs Shopify and Gmail", each tool with its mark (connection icons slice 3). */
function NeedsWords({ needs, marks }: { needs: readonly string[]; marks: Readonly<Record<string, MarkData>> }) {
  return <>Needs {needs.map((n, i) => <span key={n} className="need-mk">{i > 0 && " and "}{marks[n] && <Mark m={marks[n]} size="s" />}{n}</span>)}</>;
}

export function TaskPicker({ groups, soon, initial, store, owner, pick, ask, back, marks = {} }: {
  groups: TaskGroup[]; soon: { id: string; title: string }[]; initial: string[]; store: boolean; owner: boolean;
  /** Each tool's mark by its name, from the server. */
  marks?: Readonly<Record<string, MarkData>>;
  pick: (ids: string[]) => Promise<ActionResult>; ask: (id: string) => Promise<ActionResult>; back: () => Promise<ActionResult>;
}) {
  const [on, setOn] = useState<string[]>(initial);
  const [t, setT] = useState<ActionResult | null>(null);
  const [busy, start] = useTransition();
  const crew = crewSummary(on, groups);
  const toggle = (id: string) => setOn((xs) => (xs.includes(id) ? xs.filter((x) => x !== id) : [...xs, id]));
  const run = (f: () => Promise<ActionResult>) => start(async () => { const r = await f(); if (!r.ok || r.text) setT(r); if (r.ok) window.scrollTo({ top: 0 }); });
  const setUp = () => run(() => pick(on));
  const label = busy ? "Setting up…" : `Set up ${agentsWord(crew.agents)}`;
  return (
    <div className="ob-tasks">
      <section className="ob-list">
        <div className="stack" style={{ gap: 8 }}>
          <h1 className="ob-h2">Which of these do you do now?</h1>
          <p className="ob-sub">Pick as many as you like. Each one becomes an agent in its department. You can add more any time.</p>
          {store && <span className="ob-ok">{marks.Shopify ? <Mark m={marks.Shopify} size="s" /> : <Check color="currentColor" w={2.4} />}Shopify connected. We picked the ones your store&apos;s numbers point to.</span>}
        </div>
        {groups.map((g) => (
          <div key={g.key} className="ob-dept">
            <div className="ob-dept-h"><b>{g.name}</b><span>{g.about}</span></div>
            {g.rows.map((r) => {
              const sel = on.includes(r.id);
              return (
                <button key={r.id} type="button" className={`ob-row${sel ? " on" : ""}`} aria-pressed={sel} disabled={r.soon || !owner} onClick={() => toggle(r.id)}>
                  <span className="ob-box">{sel && <Check />}</span>
                  <span className="ob-row-t"><span>{r.title}</span><span>{r.back}</span>{r.hint && <span className="ob-hint-m">{r.hint}</span>}{r.needs.length > 0 && <span className="ob-chip-m"><NeedsWords needs={r.needs} marks={marks} /></span>}{r.soon && <span className="ob-chip-m" style={{ color: "#5F5F6B" }}>Coming soon</span>}</span>
                  {r.hint && <span className="ob-hint">{r.hint}</span>}
                  <span className={`ob-chip${r.soon ? " soon" : r.needs.length ? " need" : ""}`}>{r.soon ? "Coming soon" : r.needs.length ? <NeedsWords needs={r.needs} marks={marks} /> : "Works now"}</span>
                </button>
              );
            })}
          </div>
        ))}
        {soon.length > 0 && (
          <div className="ob-soon">
            <b>Coming soon</b>
            <span>Tap one to ask for it:</span>
            {soon.map((s) => <button key={s.id} type="button" disabled={busy || !owner} onClick={() => run(() => ask(s.id))}>{s.title}</button>)}
          </div>
        )}
      </section>
      <aside className="wg-glass ob-crew" aria-label="Your crew so far">
        <div className="wg-eyebrow">Your crew so far</div>
        <div className="ob-count">{agentsWord(crew.agents)}</div>
        <div className="ob-sub" style={{ fontSize: 13 }}>{deptsWord(crew.depts)}</div>
        {crew.rows.map((p) => <div key={p.title} className="ob-crew-row"><span>{p.title}</span><span>{p.dept}</span></div>)}
        {crew.needsLine && <div className="ob-needs">{crew.needsLine}</div>}
        <div className="ob-cost">Each agent costs only when it runs, and none runs until you start it. You start one on the next step, free during setup.</div>
        <button type="button" className="ob-btn wide" disabled={busy || !crew.agents || !owner} onClick={setUp}>{label}</button>
        <button type="button" className="ob-link" disabled={busy} onClick={() => run(back)}>Back</button>
      </aside>
      <div className="ob-bar">
        <div>{agentsWord(crew.agents)} {deptsWord(crew.depts)}</div>
        <button type="button" className="ob-btn wide" disabled={busy || !crew.agents || !owner} onClick={setUp}>{label}</button>
      </div>
      <Toast t={t} onDone={() => setT(null)} />
    </div>
  );
}

export interface RunRow { agentId: string; name: string; title: string; dept: string; back: string; ready: boolean; needs: string | null; connectHref: string | null; steps: string[]; perRun: string | null ; /** The first tool it waits on: its mark on the Connect button. */ mark?: MarkData | null }

/** First run, before it runs: the picks with a radio for each that can run, and the picked one's steps beside them. */
export function FirstRunPicker({ rows, initial, owner, blocked, run }: {
  rows: RunRow[]; initial: string | null; owner: boolean; blocked: React.ReactNode; run: (agentId: string) => Promise<ActionResult>;
}) {
  const [sel, setSel] = useState<string | null>(initial);
  const [t, setT] = useState<ActionResult | null>(null);
  const [busy, start] = useTransition();
  const s = rows.find((r) => r.agentId === sel && r.ready) ?? null;
  return (
    <div className="ob-tasks">
      <section className="ob-list" style={{ gap: 16 }}>
        <h1 className="ob-h2">Your {agentsWord(rows.length)} {rows.length === 1 ? "is" : "are"} set up. {rows.length === 1 ? "Run it first?" : "Which one goes first?"}</h1>
        <p className="ob-sub">It runs now on your real store, on us. The others are ready and start with one tap from your Company page.</p>
        <RunRows rows={rows} sel={sel} pick={busy ? undefined : setSel} />
      </section>
      <aside className="wg-glass ob-run" aria-label="First run">
        {s ? (
          <div className="stack" style={{ gap: 12 }}>
            <div className="wg-eyebrow">First run</div>
            <div className="ob-run-t">{s.name}: {s.title}</div>
            <ol className="ob-steps">{s.steps.map((x, i) => <li key={i}>{x}</li>)}</ol>
            <div className="ob-cost">{s.perRun ? `About ${s.perRun}. ` : ""}Free during setup. Anything it wants to change comes to you as a card.</div>
            {blocked}
            {owner && !blocked && <button type="button" className="ob-btn wide" disabled={busy} onClick={() => start(async () => { const r = await run(s.agentId); if (!r.ok) setT(r); })}>{busy ? "Starting…" : "Run it now"}</button>}
            {!owner && <span className="sub">An owner of this business starts the first run.</span>}
          </div>
        ) : <span className="ob-sub" style={{ fontSize: 14 }}>None of your picks can run yet: each waits on a tool. Connect one beside it, or go to your Company page and start one later.</span>}
      </aside>
      <Toast t={t} onDone={() => setT(null)} />
    </div>
  );
}

/** The picks on First run: a radio for each that can run (or a still dot once one ran), a Connect button for each that waits. */
export function RunRows({ rows, sel, pick }: { rows: RunRow[]; sel: string | null; pick?: (id: string) => void }) {
  return rows.map((r) => (
    <div key={r.agentId} className={`ob-runrow${r.ready && sel === r.agentId ? " on" : ""}${r.ready ? "" : " wait"}`}>
      {r.ready ? (
        <button type="button" className="ob-radio" aria-pressed={sel === r.agentId} aria-label={`Run ${r.name} first`} disabled={!pick} onClick={() => pick?.(r.agentId)}><i /></button>
      ) : <span aria-hidden className="ob-radio dash" />}
      <span className="ob-row-t"><span>{r.name} <span className="ob-dim">· {r.title}</span></span><span>{r.dept} · {r.back}</span></span>
      {!r.ready && r.connectHref && <a className="ob-pill" href={r.connectHref}>{r.mark && <Mark m={r.mark} size="s" />}Connect {r.needs}</a>}
    </div>
  ));
}

/** Once Shopify connects on Welcome, code reads its counts on its own; this shows that it is reading, then what it read. */
export function AutoSnapshot({ take, name }: { take: () => Promise<ActionResult>; name: string }) {
  const [r, setR] = useState<ActionResult | null>(null);
  const [busy, start] = useTransition();
  const once = useRef(false);
  const go = () => start(async () => { try { setR(await take()); } catch (e) { setR({ ok: false, text: e instanceof Error ? e.message : "Something went wrong." }); } });
  useEffect(() => { if (once.current) return; once.current = true; go(); });
  if (busy || !r) return <span className="row ink2" style={{ gap: 10, fontSize: 14 }}><span className="wg-dots" aria-hidden><i /><i /><i /></span>Reading a few numbers from {name}</span>;
  if (!r.ok) return <span className="soft-box row wrap" role="status" style={{ fontSize: 13, gap: 10 }}>Couldn’t read {name}: {r.text}<button className="btn outline sm" onClick={go}>Try again</button></span>;
  return <span className="sub">{r.text}</span>;
}

/** Shopify's store address, saved before its key (dashboard/components/welcomeShopify.tsx). */
export function StoreForm({ initial, save }: { initial: string; save: (domain: string) => Promise<ActionResult> }) {
  const [v, setV] = useState(initial);
  const [t, setT] = useState<ActionResult | null>(null);
  const [busy, start] = useTransition();
  return (
    <form className="row wrap" style={{ gap: 8 }} onSubmit={(e) => { e.preventDefault(); start(async () => { const r = await save(v); setT(r); }); }}>
      <input id="shopify-store" className="input" style={{ flex: "1 1 220px", minWidth: 0 }} maxLength={120} value={v} onChange={(e) => setV(e.target.value)} placeholder="your-store.myshopify.com" aria-label="Your store’s .myshopify.com address" />
      <button className="btn dark sm" disabled={busy || !v.trim()}>Save</button>
      <Toast t={t} onDone={() => setT(null)} />
    </form>
  );
}
