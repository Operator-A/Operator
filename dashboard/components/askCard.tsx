"use client";
// The hand-off cards in the chief of staff's chat (docs/handoffs.md, slice 1), as in the approved mockup:
// - the plan (Ask me): who it wants to ask and what, up to how much, with Go and Not now;
// - the work: each hand-off with its state and cost, the ask's cost against its budget, polled while it runs
//   (app/(room)/ask/live), and Who did what once the answer is in;
// - "Not handed out" when the plan was skipped.
// Money and minutes are worked out in code on the server; this only draws them.
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState, useTransition } from "react";
import type { AskView } from "@/core/handoffs";
import { STATE_WORDS, usd, firstLine, type HandoffState } from "@/core/handoff-rules";

export interface AskActs { go: (askId: string) => Promise<{ ok: boolean; text: string }>; skip: (askId: string) => Promise<{ ok: boolean; text: string }> }

const TINTS = ["ho-t0", "ho-t1", "ho-t2", "ho-t3"];
const tint = (i: number) => TINTS[i % TINTS.length];
const ini = (n: string) => (n.trim()[0] ?? "?").toUpperCase();
const POLL_MS = 5000;

const chipOf = (s: string) => (s === "working" ? "work" : s === "done" ? "done" : s === "queued" || s === "waiting_ok" ? "wait" : "stop");
const dotOf = (s: string) => (s === "working" ? "live" : s === "done" ? "done" : "grey");
const minsOf = (from: string, to: number) => `${Math.max(1, Math.round((to - Date.parse(from)) / 60_000))} min`;

/** The plan waiting for Go. */
function Plan({ v, who, acts, canDecide, controls, settingsHref }: { v: AskView; who: string; acts: AskActs | null; canDecide: boolean; controls: boolean; settingsHref: string | null }) {
  const [busy, start] = useTransition();
  const [said, setSaid] = useState<{ ok: boolean; text: string } | null>(null);
  const tap = (f: (id: string) => Promise<{ ok: boolean; text: string }>) => start(async () => {
    try { setSaid(await f(v.id)); } catch (e) { setSaid({ ok: false, text: e instanceof Error ? e.message : "That didn’t go through." }); }
  });
  return (
    <div className="ho-plan" role="group" aria-label={`${who} wants to hand this out`}>
      <span className="ho-plan-h"><b>{who} wants to hand this out</b><span className="ho-chip-ask">Ask me</span></span>
      {v.rows.map((r, i) => (
        <div key={r.id} className={`ho-task${i === 0 ? " first" : ""}`}>
          <span className={`ho-av ${tint(i)}`}>{ini(r.name)}</span>
          <span className="ho-task-t"><b>{r.name}</b>{r.seat && <span className="ho-seat"> · {r.seat}</span>}<br />{r.task}</span>
        </div>
      ))}
      <span className="ho-plan-f">
        <span className="ho-plan-lim">Up to <b>{usd(v.budgetUsd)}</b> and 30 minutes. Each agent works with its own tools and budget.</span>
        {canDecide && acts && <>
          <button type="button" className="ho-btn" disabled={busy || !!said?.ok} onClick={() => tap(acts.skip)}>Not now</button>
          <button type="button" className="ho-btn dark" disabled={busy || !controls || !!said?.ok} title={controls ? undefined : "Real runs are off on this OPERATOR"} onClick={() => tap(acts.go)}>{busy ? "…" : "Go"}</button>
        </>}
      </span>
      {said && <span className={said.ok ? "dp-saved" : "dp-note dp-bad"}>{said.text}</span>}
      {!canDecide && <span className="dp-note">An approver or owner taps Go.</span>}
      {settingsHref && <Link href={settingsHref} className="ho-lnk">Let {who} hand out work without asking</Link>}
    </div>
  );
}

/** The work: who is on it, each one's state and cost, and the ask's cost against its budget. */
function Work({ v: first, who }: { v: AskView; who: string }) {
  const router = useRouter();
  const [v, setV] = useState(first);
  const [drawn, setDrawn] = useState(first);
  if (drawn !== first) { setDrawn(first); setV(first); }
  const [now, setNow] = useState(() => Date.now());
  const going = v.state === "working" || v.state === "rolling_up";
  useEffect(() => {
    if (!going) return;
    let stop = false;
    const t = setTimeout(async () => {
      try {
        const res = await fetch(`/ask/live?ask=${v.id}`, { cache: "no-store" });
        if (!res.ok || stop) return;
        const got = (await res.json()).ask as AskView | undefined;
        if (!got || stop) return;
        setV(got); setNow(Date.now());
        if (got.state !== "working" && got.state !== "rolling_up") router.refresh(); // refresh-ok: the ask ended, so its answer is drawn on the server
      } catch { /* the next poll tries again */ }
    }, POLL_MS);
    return () => { stop = true; clearTimeout(t); };
  });
  const pct = Math.max(0, Math.min(100, v.budgetUsd ? (v.spentUsd / v.budgetUsd) * 100 : 0));
  const title = going ? "Your team is on it" : v.state === "stopped" ? "Stopped · who did what" : "Who did what";
  const waitingOn = v.rows.filter((r) => r.state === "working" || r.state === "queued").map((r) => r.name);
  return (
    <div className="ho-work" aria-live="polite">
      <span className="ho-work-h"><b>{title}</b><span className="ho-work-n">{usd(v.spentUsd)} of {usd(v.budgetUsd)}{going ? ` · ${minsOf(v.createdAt, now)}` : ""}</span></span>
      <div className="ho-bar" aria-hidden="true"><i style={{ width: `${pct}%` }} /></div>
      <div className="ho-row">
        <span className={`ho-dot ${going ? "grey" : "done"}`} />
        <b>{who}</b>
        <span className="ho-what">{going ? (waitingOn.length ? `Waiting for ${waitingOn.join(" and ")}` : "Writing one answer") : "Wrote one answer"}</span>
        <span className={`ho-chip ${going ? "wait" : "done"}`}>{going ? "Waiting" : "Done"}</span>
        <span className="ho-cost" />
      </div>
      {v.rows.map((r) => (
        <div key={r.id} className="ho-row in">
          <span className={`ho-dot ${dotOf(r.state)}`} />
          <b>{r.runId ? <Link href={`/runs/${r.runId}`}>{r.name}</Link> : r.name}</b>
          <span className="ho-what" title={r.result ?? r.task}>{firstLine(r.state === "done" || r.state === "failed" || r.state === "refused" || r.state === "stopped" ? r.result || r.task : r.task, 90)}{r.outside ? " · Data" : ""}</span>
          <span className={`ho-chip ${chipOf(r.state)}`}>{STATE_WORDS[r.state as HandoffState] ?? r.state}</span>
          <span className="ho-cost">{usd(r.costUsd)}</span>
        </div>
      ))}
    </div>
  );
}

/** The card under a reply of the chief of staff: the plan, the work, or "not handed out". */
export function AskCard({ v, who, acts, canDecide, controls, settingsHref }: { v: AskView; who: string; acts: AskActs | null; canDecide: boolean; controls: boolean; settingsHref: string | null }) {
  if (v.state === "waiting_ok") return <Plan v={v} who={who} acts={acts} canDecide={canDecide} controls={controls} settingsHref={settingsHref} />;
  if (v.state === "skipped") return <span className="ho-skip">Not handed out. {who} answered from what it could already read.</span>;
  return <Work v={v} who={who} />;
}
