"use client";
// First-run setup's client parts (docs/setup.md, task-first onboarding slice 3), ported from the approved mockup
// (Your tools, Pick your tasks, First run): the tools to tick and connect, the task picker with Your crew so far, and First run's
// pick. Picking runs in the browser; each button calls one server action, which revalidates /start (never a
// second render from the browser, docs/speed.md).
import type { MarkData } from "@/core/connection-marks";
import Link from "next/link";
import { Mark } from "./mark";
import { useEffect, useRef, useState, useTransition } from "react";
import type { ActionResult } from "@/dashboard/actions";
import { agentsWord, crewSummary, deptsWord, moreWhy, type TaskGroup } from "@/core/crew-rules";
import type { MoreRow, PickRow } from "@/core/start-rules";
import { Toast } from "./client";

const Check = ({ size = 14, color = "#fff", w = 3 }: { size?: number; color?: string; w?: number }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth={w} aria-hidden="true"><path d="M5 12l5 5 9-10" /></svg>
);

/** One tool on Your tools, as the server worked it out: its mark, whether it's connected, and where its Connect goes. */
export interface ToolRow {
  id: string; name: string; gives: string; mark: MarkData | null;
  /** pick: Google Analytics signed in but no property picked yet. */
  state: "connected" | "paused" | "pick" | "not";
  who: string | null;
  /** Where Connect goes: a sign-in that comes back to /start, or the key form on Connections. Null for Shopify's panel here. */
  href: string | null;
}

/**
 * Your tools (decided 2026-12-06), ported from the approved mockup: the business name and website, then every tool to
 * tick, each ticked one with its Connect. Shopify's key form opens under the grid; every other Connect saves the ticks
 * first, then goes to its sign-in, which comes back here. Next and I'll connect later both save and go on.
 */
export function ToolsForm({ name, site, tools, uses, owner, shopify, snapshot, save, keep }: {
  name: string; site: string; tools: ToolRow[]; uses: string[]; owner: boolean;
  /** Shopify's steps and key form, drawn by the server. */
  shopify: React.ReactNode;
  /** The snapshot once Shopify is connected. */
  snapshot: React.ReactNode;
  save: (name: string, site: string, tz: string, uses: string[]) => Promise<ActionResult>;
  keep: (uses: string[]) => Promise<ActionResult>;
}) {
  const [n, setN] = useState(name), [w, setW] = useState(site);
  const [on, setOn] = useState<string[]>(() => tools.filter((t) => t.state === "connected" || t.state === "paused" || uses.includes(t.id)).map((t) => t.id));
  const [shop, setShop] = useState(false);
  const [t, setT] = useState<ActionResult | null>(null);
  const [busy, start] = useTransition();
  const [going, setGoing] = useState<string | null>(null);
  const connected = tools.filter((x) => x.state === "connected").length;
  const toggle = (id: string) => setOn((xs) => (xs.includes(id) ? xs.filter((x) => x !== id) : [...xs, id]));
  const go = () => start(async () => {
    const tz = (() => { try { return Intl.DateTimeFormat().resolvedOptions().timeZone; } catch { return ""; } })();
    const r = await save(n, w, tz, on);
    if (!r.ok) setT(r); else window.scrollTo({ top: 0 });
  });
  const connect = (x: ToolRow) => {
    if (!x.href) { setShop((o) => !o); return; }
    const href = x.href;
    setGoing(x.id);
    start(async () => {
      const r = await keep(on);
      if (!r.ok) { setGoing(null); setT(r); return; }
      window.location.assign(href);
    });
  };
  const verb = (x: ToolRow) => (x.state === "paused" ? `Reconnect ${x.name}` : x.state === "pick" ? "Pick a property" : `Connect ${x.name}`);
  return (
    <section className="ob-tl wg-enter" aria-labelledby="tools-h">
      <div className="ob-tl-head">
        <h1 id="tools-h" className="ob-h2">Which of these do you use?</h1>
        <p className="ob-sub">Tick the tools you already run your business on and connect them. Your agents read them, and your task list is built from them.</p>
      </div>
      <div className="ob-fields ob-tl-fields">
        <label>Business name<input className="ob-in" value={n} maxLength={80} onChange={(e) => setN(e.target.value)} autoComplete="organization" disabled={!owner} /></label>
        <label>Website (optional)<input className="ob-in" value={w} maxLength={200} onChange={(e) => setW(e.target.value)} placeholder="your-store.com" inputMode="url" autoComplete="url" disabled={!owner} /></label>
      </div>
      <div className="ob-tl-grid">
        {tools.map((x) => {
          const ticked = on.includes(x.id), isOn = x.state === "connected";
          return (
            <div key={x.id} className={`ob-tl-tile${ticked ? " on" : ""}`}>
              <button type="button" className="ob-tl-pick" aria-pressed={ticked} disabled={!owner || isOn || busy} onClick={() => toggle(x.id)}>
                <span className="ob-tl-box" aria-hidden="true">{ticked && <Check size={12} />}</span>
                {x.mark ? <Mark m={x.mark} size="m" /> : <span className="ob-tl-ini" aria-hidden="true">{x.name.slice(0, 1)}</span>}
                <span className="ob-tl-words"><b>{x.name}</b><span>{isOn && x.who ? x.who : x.gives}</span></span>
              </button>
              {isOn ? <span className="ob-tl-ok">Connected</span>
                : ticked && owner ? <button type="button" className="ob-tl-go" disabled={busy} aria-expanded={x.href ? undefined : shop} onClick={() => connect(x)}>{going === x.id ? "Opening…" : verb(x)}</button>
                : null}
            </div>
          );
        })}
      </div>
      {shop && on.includes("shopify") && !tools.some((x) => x.id === "shopify" && x.state === "connected") && <div className="ob-connect ob-tl-shop">{shopify}</div>}
      {snapshot}
      <Link className="ob-link ob-tl-ask" href="/connections">Use something that isn&apos;t here? Ask for it on Connections</Link>
      {owner ? (
        <div className="ob-tl-go-row">
          <button type="button" className="ob-btn wide" disabled={busy} onClick={go}>{busy ? "Saving…" : connected ? `Next: your brand book (${connected} connected)` : "Next: your brand book"}</button>
          <button type="button" className="ob-link" disabled={busy} onClick={go}>I&apos;ll connect my tools later</button>
        </div>
      ) : <span className="sub">An owner of this business sets it up.</span>}
      <Toast t={t} onDone={() => setT(null)} />
    </section>
  );
}

/**
 * Pick your tasks (tools-first onboarding slice 3, decided 2026-12-06), ported from the approved mockup: "Suggested for
 * your tools" (every tool connected; those using a connected tool pre-checked), then "More tasks that need another
 * tool", folded unless nothing is suggested, each with a Connect chip (tools ticked on Your tools first). A More task
 * can still be picked: its agent waits for the tool. Coming soon to ask for, and Your crew so far beside it.
 */
const PICKS_KEY = "operator-setup-picks";

export function TaskPicker({ suggested, more, soon, groups, initial, owner, pick, ask, back, tools, connect, marks = {} }: {
  suggested: PickRow[]; more: MoreRow[]; soon: { id: string; title: string }[];
  /** The whole list, for Your crew so far. */
  groups: TaskGroup[]; initial: string[]; owner: boolean;
  /** Each tool's mark by its name, from the server. */
  marks?: Readonly<Record<string, MarkData>>;
  /** The tools connected now, by name (their marks beside "Suggested for your tools"). */
  tools: string[];
  /** Where each tool's Connect goes, by tile id, from the server. */
  connect: Readonly<Record<string, string>>;
  pick: (ids: string[]) => Promise<ActionResult>; ask: (id: string) => Promise<ActionResult>; back: () => Promise<ActionResult>;
}) {
  const [on, setOn] = useState<string[]>(initial);
  const [open, setOpen] = useState(!suggested.length || more.some((r) => initial.includes(r.id)));
  // a Connect leaves /start: the ticks wait in this tab and come back with the founder (only ids on the list)
  useEffect(() => {
    const raw = sessionStorage.getItem(PICKS_KEY);
    if (!raw) return;
    sessionStorage.removeItem(PICKS_KEY);
    try {
      const known = new Set(groups.flatMap((g) => g.rows.filter((r) => !r.soon).map((r) => r.id)));
      const ids = (JSON.parse(raw) as unknown[]).map(String).filter((id) => known.has(id));
      // after this render, not inside it (the page drew the server's picks first)
      if (ids.length) void Promise.resolve().then(() => { setOn(ids); if (more.some((r) => ids.includes(r.id))) setOpen(true); });
    } catch { /* a bad value is dropped */ }
  }, [groups, more]);
  const keepPicks = () => { try { sessionStorage.setItem(PICKS_KEY, JSON.stringify(on)); } catch { /* private mode: the ticks start again */ } };
  const [t, setT] = useState<ActionResult | null>(null);
  const [busy, start] = useTransition();
  const crew = crewSummary(on, groups);
  const toggle = (id: string) => setOn((xs) => (xs.includes(id) ? xs.filter((x) => x !== id) : [...xs, id]));
  const run = (f: () => Promise<ActionResult>) => start(async () => { const r = await f(); if (!r.ok || r.text) setT(r); if (r.ok) window.scrollTo({ top: 0 }); });
  const setUp = () => run(() => pick(on));
  const label = busy ? "Setting up…" : crew.agents ? `Set up ${agentsWord(crew.agents)}` : "Pick at least one";
  const box = (sel: boolean) => <span className="ob-box">{sel && <Check />}</span>;
  return (
    <div className="ob-tasks">
      <section className="ob-list">
        <div className="stack" style={{ gap: 6 }}>
          <h1 className="ob-h2">Pick the jobs to hand off.</h1>
          <p className="ob-sub">{tools.length ? "These work with the tools you connected. Each pick becomes an agent." : "Nothing is connected yet, so most tasks wait on a tool. Connect one below, or pick now and connect later."}</p>
        </div>
        {suggested.length > 0 && (
          <>
            <div className="ob-pk-h">Suggested for your tools{tools.length > 0 && <span className="ob-pk-mk">{tools.map((n) => marks[n] ? <Mark key={n} m={marks[n]} size="s" /> : null)}</span>}</div>
            <div className="ob-pk-rows">
              {suggested.map((r) => {
                const sel = on.includes(r.id);
                return (
                  <button key={r.id} type="button" className={`ob-pk${sel ? " on" : ""}`} aria-pressed={sel} disabled={!owner} onClick={() => toggle(r.id)}>
                    {box(sel)}
                    <span className="ob-pk-t"><b>{r.title}</b><span>{r.back}</span></span>
                    {r.hint && <span className="ob-pk-hint">{r.hint}</span>}
                    <span className="ob-pk-uses">{r.uses.length ? r.uses.join(" + ") : "No tool needed"}</span>
                  </button>
                );
              })}
            </div>
          </>
        )}
        {more.length > 0 && (
          <>
            <button type="button" className="ob-pk-more" aria-expanded={open} onClick={() => setOpen((o) => !o)}>
              More tasks that need another tool<span>{open ? "Hide" : `${more.length} more`}</span>
            </button>
            {open && (
              <div className="ob-pk-rows">
                {more.map((r) => {
                  const sel = on.includes(r.id), href = connect[r.tool], tool = r.needs[r.missing.indexOf(r.tool)] ?? r.needs[0];
                  return (
                    <div key={r.id} className={`ob-pk dim${sel ? " on" : ""}`}>
                      <button type="button" className="ob-pk-tick" aria-pressed={sel} aria-label={`Pick ${r.title}`} disabled={!owner} onClick={() => toggle(r.id)}>{box(sel)}</button>
                      <span className="ob-pk-t"><b>{r.title}</b><span>{moreWhy(r)}</span></span>
                      {r.hint && <span className="ob-pk-hint">{r.hint}</span>}
                      {owner && href && <a className="ob-pk-go" href={href} onClick={keepPicks}>{marks[tool] && <span className="btn-mk sm"><Mark m={marks[tool]} size="s" /></span>}Connect {tool}</a>}
                    </div>
                  );
                })}
              </div>
            )}
          </>
        )}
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
        <div className="ob-cost">Each agent reads your brand book as you keep it. Only the one you run first goes on duty; the rest wait on your Company page. Each costs only when it runs.</div>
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
        ) : null}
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

