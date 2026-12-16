"use client";
// First-run setup's client parts (docs/setup.md), ported from the approved mockup: Your tools (the tools to tick and
// connect) and the Shopify snapshot. Each button calls one server action, which revalidates /start (never a second
// render from the browser, docs/speed.md). Pick your tasks and First run left with the agents (decided 2026-12-13).
import type { MarkData } from "@/core/connection-marks";
import Link from "next/link";
import { Mark } from "./mark";
import { useEffect, useRef, useState, useTransition } from "react";
import type { ActionResult } from "@/dashboard/actions";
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
        <p className="ob-sub">Tick the tools you already run your business on and connect them. Your jobs read them, and your first jobs are picked from them.</p>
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
          <button type="button" className="ob-btn wide" disabled={busy} onClick={go}>{busy ? "Saving…" : connected ? `Next: your handbook (${connected} connected)` : "Next: your handbook"}</button>
          <button type="button" className="ob-link" disabled={busy} onClick={go}>I&apos;ll connect my tools later</button>
        </div>
      ) : <span className="sub">An owner of this business sets it up.</span>}
      <Toast t={t} onDone={() => setT(null)} />
    </section>
  );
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

