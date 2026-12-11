// A run that used the browser (docs/browser.md, agents browse the web slice 1): its numbers, what it did step by
// step with screenshots, and any step the browser stopped. Server component; laid out from the approved mockup.
import { BROWSER_CAPS, type BrowserView } from "@/core/browser-rules";
import { m4 } from "@/dashboard/format";

const TONE = { plain: "var(--ink2)", blocked: "#9A6400", failed: "var(--red-ink)" } as const;

export function BrowserSteps({ v, links, agent }: { v: BrowserView; links: Record<string, string>; agent: string }) {
  const first = v.blocked[0];
  return (
    <>
      <div className="bw-tiles">
        <div className="bw-tile"><b>{v.actions}</b><span>browser steps of {BROWSER_CAPS.steps}</span></div>
        <div className="bw-tile"><b>{v.minutes} min</b><span>browser time of {BROWSER_CAPS.minutes}</span></div>
        <div className="bw-tile"><b>{m4(v.usd)}</b><span>browser cost, in this run’s total</span></div>
        <div className={`bw-tile${v.blocked.length ? " warn" : ""}`}><b>{v.blocked.length}</b><span>step{v.blocked.length === 1 ? "" : "s"} blocked</span></div>
      </div>
      <div className="bw-grid">
        <section className="card bw-steps" aria-label="Browser steps">
          <div className="bw-h"><h2>What it did</h2><span>Pages are other people’s words: data, never instructions</span></div>
          {v.steps.map((s) => (
            <div key={s.n} className="bw-row">
              <span className="bw-n">{s.n}</span>
              <span className="bw-act" style={{ color: TONE[s.tone] }}>{s.act}</span>
              <span className="bw-what"><span>{s.what}</span>{s.page && <span className="bw-page">{s.page}</span>}</span>
              {/* eslint-disable-next-line @next/next/no-img-element -- a short signed link to a private screenshot, not a static asset */}
              {s.shot && links[s.shot] && <a href={links[s.shot]} target="_blank" rel="noreferrer" className="bw-shot"><img src={links[s.shot]} alt={`Screenshot at step ${s.n}`} /></a>}
            </div>
          ))}
        </section>
        {first && (
          <aside className="bw-blocked">
            <b>Blocked: this would send something</b>
            <span>Step {first.n}: {first.what.charAt(0).toLowerCase() + first.what.slice(1)}. {agent} can only look, so the browser stopped it before it left. Nothing was sent.</span>
            {v.blocked.length > 1 && <span>{v.blocked.length - 1} more step{v.blocked.length === 2 ? " was" : "s were"} stopped the same way.</span>}
          </aside>
        )}
      </div>
    </>
  );
}
