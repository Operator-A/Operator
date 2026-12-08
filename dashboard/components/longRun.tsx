"use client";
// Long runs on the agent page (docs/desk.md, "Long runs"; agent desk slice 3): the live card on Its work while a long
// run goes (steps, spend and time against their limits, its last steps, Stop), and the Run length editor in How it
// works. The card polls one small route for its own numbers; it renders the page again only once, when the run ends.
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { longMonth, type LiveCard } from "@/core/long-run-rules";
import type { RunLengthView } from "@/dashboard/agentPage";
import { clock } from "@/dashboard/dept-feed";

type Result = { ok: boolean; text: string };

/** How often the live card asks for its numbers while a long run goes. */
export const LONG_POLL_MS = 4000;

function Meter({ label, now, of, pct }: { label: string; now: string; of: string; pct: number }) {
  return (
    <div className="lr-m">
      <span>{label}</span>
      <b>{now} <i>{of}</i></b>
      <span className="lr-bar" aria-hidden="true"><span style={{ width: `${pct}%` }} /></span>
    </div>
  );
}

/** The live card: Working on a long job. Stop asks the run to wrap up at its next step. */
export function LongRunCard({ agentId, initial, startedAt, tz, stop }: { agentId: string; initial: LiveCard; startedAt: string; tz: string; stop: ((runId: string) => Promise<Result>) | null }) {
  const router = useRouter();
  const [c, setC] = useState<LiveCard>(initial);
  const [note, setNote] = useState<string | null>(null);
  const [asking, setAsking] = useState(false);
  const [drawn, setDrawn] = useState(initial);
  if (drawn !== initial) { setDrawn(initial); setC(initial); }
  useEffect(() => {
    let gone = false;
    const h = setInterval(async () => {
      try {
        const res = await fetch(`/agents/${agentId}/live`, { cache: "no-store" });
        if (!res.ok || gone) return;
        const j = (await res.json()) as { live: LiveCard | null };
        if (gone) return;
        if (j.live) setC(j.live);
        else { gone = true; clearInterval(h); router.refresh(); } // refresh-ok: polling a live run; it ended, so its result shows
      } catch { /* the next tick tries again */ }
    }, LONG_POLL_MS);
    return () => { gone = true; clearInterval(h); };
  }, [agentId, router]);
  const onStop = async () => {
    if (!stop || asking) return;
    setAsking(true);
    setC((x) => ({ ...x, stopping: true }));
    try { const r = await stop(c.runId); setNote(r.text); if (!r.ok) setC((x) => ({ ...x, stopping: false })); }
    catch { setNote("Couldn’t ask it to stop. Try again."); setC((x) => ({ ...x, stopping: false })); }
    finally { setAsking(false); }
  };
  const now = c.lines[c.lines.length - 1];
  return (
    <div className="lr-card" role="status" aria-live="polite">
      <span className="lr-h"><span className="lr-dot" aria-hidden="true" /><b>{c.stopping ? "Wrapping up its long job" : "Working on a long job"}</b><span className="lr-t"><span className="lr-wide">Started {clock(startedAt, tz)} · </span>{c.minutes} min<span className="lr-wide"> so far</span></span></span>
      <div className="lr-ms">
        <Meter label="Steps" now={String(c.steps)} of={`of up to ${c.maxSteps}`} pct={c.stepPct} />
        <Meter label="Spent" now={`$${c.spent.toFixed(2)}`} of={`of $${c.cap.toFixed(2)}`} pct={c.spentPct} />
        <Meter label="Time" now={`${c.minutes} min`} of={`of ${c.maxMinutes}`} pct={c.timePct} />
      </div>
      {c.lines.length > 0 && (
        <ul className="lr-steps">
          {c.lines.map((l, i) => <li key={i} className={l.done ? "done" : "now"}><span aria-hidden="true">{l.done ? "✓" : "•"}</span>{l.done ? l.label : <b>{l.label}</b>}</li>)}
        </ul>
      )}
      {now && <span className="lr-now">Now: <b>{now.label.toLowerCase()}</b></span>}
      <span className="lr-f">
        <span>{note ?? (c.stopping ? "It wraps up at its next step and writes where it left off." : "Stops by itself at any limit and writes where it left off.")}</span>
        <Link href={`/runs/${c.runId}`}>Watch the steps</Link>
        {stop && <button type="button" className="dp-btn" onClick={onStop} disabled={asking || c.stopping}>{c.stopping ? "Stopping" : "Stop"}</button>}
      </span>
    </div>
  );
}

/** Run length in How it works: Quick or Long, and the most a long run may spend. */
export function RunLengthEditor({ v, name, length, cap, onPick, onCap }: { v: RunLengthView; name: string; length: "quick" | "long"; cap: string; onPick: (l: "quick" | "long") => void; onCap: (s: string) => void }) {
  const long = length === "long";
  const capN = Number(cap);
  const month = v.pace ? longMonth({ runsPerMonth: v.pace, capUsd: Number.isFinite(capN) && capN > 0 ? capN : v.capUsd, avgLongUsd: v.avgLongUsd }) : null;
  return (
    <div className="apg-ed">
      <div className="lr-pick" role="radiogroup" aria-label="Run length">
        <button type="button" role="radio" aria-checked={!long} className={!long ? "on" : undefined} onClick={() => onPick("quick")}>
          <b>Quick</b><span>Up to {v.quick.maxSteps} steps, ${v.quick.maxCostUsd.toFixed(2)} and 5 minutes. For checks and short reports.</span>
        </button>
        <button type="button" role="radio" aria-checked={long} className={long ? "on" : undefined} onClick={() => onPick("long")}>
          <b>Long</b><span>Up to {v.long.maxSteps} steps and {v.long.maxMinutes} minutes. For research, pricing and plans that take a while.</span>
        </button>
      </div>
      {long && <>
        <label htmlFor="lr-cap">Most a long run may spend</label>
        <div className="row2"><span>$</span><input id="lr-cap" type="number" min={v.long.cap.min} max={v.long.cap.max} step={0.5} value={cap} onChange={(e) => onCap(e.target.value)} style={{ width: 100 }} /><span className="dp-note">up to ${v.long.cap.max.toFixed(2)}</span></div>
        <span className="lr-est">{month != null ? `About $${month} a month at ${name}’s pace.` : `${name} runs only when you press Run now.`} Its daily budget still holds.</span>
      </>}
    </div>
  );
}
