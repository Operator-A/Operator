"use client";
// Your AI (docs/setup.md, tools-first onboarding slice 2, decided 2026-12-06), ported from the approved mockup's "Your AI":
// Claude and ChatGPT tabs, each click by click, OPERATOR's MCP address with Copy, and, on setup's step, a status that
// turns to Connected by itself. The status asks one read-only action every few seconds while the page is open and
// nothing is connected yet, and stops once it is (never a page refresh, docs/speed.md). Settings > Connected apps shows
// the same steps without the status, since its list already shows each connection.
import { useEffect, useState, useTransition } from "react";
import type { ActionResult } from "@/dashboard/actions";
import { Toast } from "./client";

export interface AiAppView { id: string; name: string; steps: string[]; note: string | null }
type Status = ActionResult & { who: string | null };

const POLL_MS = 4000, POLL_FOR_MS = 20 * 60e3;
const CHECK = <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" aria-hidden="true"><path d="M5 12l5 5 9-10" /></svg>;

export function AiConnect({ address, apps, business, who: firstWho = null, poll }: {
  address: string; apps: AiAppView[]; business: string;
  /** The app this member already connected, or null. */
  who?: string | null;
  /** On setup's step: the read-only status check. Without it there is no status column. */
  poll?: () => Promise<Status>;
}) {
  const [app, setApp] = useState(apps[0]?.id ?? "claude");
  const [copied, setCopied] = useState(false);
  const [who, setWho] = useState<string | null>(firstWho);
  const a = apps.find((x) => x.id === app) ?? apps[0];
  useEffect(() => {
    if (!poll || who) return;
    let until = Date.now() + POLL_FOR_MS;
    const ask = () => poll().then((r) => { if (r.ok && r.who) setWho(r.who); }).catch(() => {});
    const id = window.setInterval(() => {
      if (Date.now() > until || document.visibilityState !== "visible") return;
      void ask();
    }, POLL_MS);
    // back from Claude or ChatGPT after a while: ask at once, and keep asking for a while again
    const back = () => { if (document.visibilityState === "visible") { until = Date.now() + POLL_FOR_MS; void ask(); } };
    document.addEventListener("visibilitychange", back);
    return () => { window.clearInterval(id); document.removeEventListener("visibilitychange", back); };
  }, [poll, who]);
  // where the browser can't copy (an http address, say), the address stays on screen to select by hand
  const copy = () => { if (!navigator.clipboard) return; navigator.clipboard.writeText(address).then(() => { setCopied(true); window.setTimeout(() => setCopied(false), 2000); }).catch(() => {}); };
  return (
    <div className={`ai-cx${poll ? "" : " solo"}`}>
      <section className="ai-how">
        <div role="tablist" aria-label="Which AI" className="ai-tabs">
          {apps.map((x) => <button key={x.id} type="button" role="tab" aria-selected={x.id === app} className={x.id === app ? "on" : ""} onClick={() => setApp(x.id)}>{x.name}</button>)}
        </div>
        <ol className="ai-steps">{a.steps.map((s, i) => <li key={i}><span aria-hidden="true">{i + 1}</span><span>{s}</span></li>)}</ol>
        {a.note && <span className="ai-note">{a.note}</span>}
        <div className="ai-addr"><code>{address}</code><button type="button" onClick={copy}>{copied ? "Copied" : "Copy"}</button></div>
      </section>
      {poll && (
        <aside className="ai-side" aria-live="polite">
          <div className="wg-eyebrow">Status</div>
          {who ? (
            <div className="ai-st"><span className="ai-ok">{CHECK}{who} is connected</span><span>Signed in as you, in {business}. Disconnect any time on Settings, Connected apps.</span></div>
          ) : (
            <div className="ai-st"><span className="ai-wait"><i aria-hidden="true" />Waiting for {a.name}</span><span>This turns to Connected by itself once you tap Allow.</span></div>
          )}
          <div className="ai-can">
            <b>Your AI can</b>
            <span>Interview you for your brand book and save drafts</span>
            <span>Draft agents, actions and chains for you</span>
            <span>Read what your agents did</span>
            <b>It can never</b>
            <span>Approve a card, go live, or change a connection</span>
          </div>
        </aside>
      )}
    </div>
  );
}

/** Setup's Your AI step: why, the steps, then Next or Skip, each one server action that moves setup on. */
export function AiStep({ address, apps, business, who, poll, next, owner }: {
  address: string; apps: AiAppView[]; business: string; who: string | null;
  poll: () => Promise<Status>; next: () => Promise<ActionResult>; owner: boolean;
}) {
  const [t, setT] = useState<ActionResult | null>(null);
  const [busy, start] = useTransition();
  const go = () => start(async () => { const r = await next(); if (!r.ok) setT(r); else window.scrollTo({ top: 0 }); });
  return (
    <section className="ai-step wg-enter" aria-labelledby="ai-h">
      <div className="bs-head">
        <div className="wg-eyebrow">About 2 minutes</div>
        <h1 id="ai-h" className="ob-h1">Connect your AI to OPERATOR.</h1>
        <p className="ob-lede">Add OPERATOR to Claude or ChatGPT. Then your AI can fill in your brand book with you, and draft agents and chains for you. It only drafts: going live stays a tap here.</p>
      </div>
      <AiConnect address={address} apps={apps} business={business} who={who} poll={poll} />
      <div className="bs-go">
        {owner ? (
          <>
            <button type="button" className="ob-btn wide" disabled={busy} onClick={go}>{busy ? "Saving…" : "Next: your brand book"}</button>
            <button type="button" className="ob-link" disabled={busy} onClick={go}>Skip for now. Connect it later on Settings.</button>
          </>
        ) : <span className="ob-sub">An owner of this business sets it up. You can connect your own AI on Settings, Connected apps.</span>}
      </div>
      <Toast t={t} onDone={() => setT(null)} />
    </section>
  );
}
