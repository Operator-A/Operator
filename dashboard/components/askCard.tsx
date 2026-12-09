"use client";
// The hand-off cards in a chat (docs/handoffs.md), as in the approved mockup:
// - the plan (Ask me): who it wants to ask and what, up to how much, with Go and Not now;
// - the work (slice 2): the tree of who is on it (each hand-off under the agent that handed it on, indented), a live dot
//   per agent, the ask's cost against its budget, minutes so far and Stop, polled while it runs (app/(room)/ask/live),
//   with Go and Not now on a team's plan waiting inside it; Who did what once the answer is in;
// - "Not handed out" when the plan was skipped.
// Money and minutes are worked out in code on the server; this only draws them.
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState, useTransition } from "react";
import type { AskView } from "@/core/handoffs";
import { STATE_WORDS, usd, firstLine, type HandoffState } from "@/core/handoff-rules";

type Act = (askId: string) => Promise<{ ok: boolean; text: string }>;
export interface AskActs { go: Act; skip: Act; stop?: Act }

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
        <span className="ho-plan-lim">Up to <b>{usd(v.budgetUsd)}</b> and 30 minutes. They may hand parts to their own team.</span>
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

/** The work: the tree of who is on it, each one's state and cost, the ask's cost against its budget, and Stop. */
function Work({ v: first, who, acts, canDecide, controls }: { v: AskView; who: string; acts: AskActs | null; canDecide: boolean; controls: boolean }) {
  const router = useRouter();
  const [v, setV] = useState(first);
  const [drawn, setDrawn] = useState(first);
  if (drawn !== first) { setDrawn(first); setV(first); }
  const [now, setNow] = useState(() => Date.now());
  const [busy, start] = useTransition();
  const [said, setSaid] = useState<{ ok: boolean; text: string } | null>(null);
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
  const tap = (f: Act | undefined) => f && start(async () => {
    try { setSaid(await f(v.id)); } catch (e) { setSaid({ ok: false, text: e instanceof Error ? e.message : "That didn’t go through." }); }
  });
  const pct = Math.max(0, Math.min(100, v.budgetUsd ? (v.spentUsd / v.budgetUsd) * 100 : 0));
  const title = going ? "Your team is on it" : v.state === "stopped" ? "Stopped · who did what" : "Who did what";
  const top = v.rows.filter((r) => r.depth <= 1);
  const waitingOn = top.filter((r) => r.state === "working" || r.state === "queued" || r.state === "waiting_ok").map((r) => r.name);
  const waitingGo = going && v.rows.some((r) => r.state === "waiting_ok");
  const mins = minsOf(v.startedAt ?? v.createdAt, going ? now : Date.parse(v.endedAt ?? "") || now);
  return (
    <div className="ho-work" aria-live="polite">
      <span className="ho-work-h"><b>{title}</b><span className="ho-work-n">{usd(v.spentUsd)} of {usd(v.budgetUsd)} · {mins}</span>
        {going && canDecide && acts?.stop && <button type="button" className="ho-btn sm" disabled={busy || !!said?.ok} onClick={() => tap(acts.stop)}>{busy ? "…" : "Stop"}</button>}
      </span>
      <div className="ho-bar" aria-hidden="true"><i style={{ width: `${pct}%` }} /></div>
      <div className="ho-row">
        <span className={`ho-dot ${going ? "grey" : "done"}`} />
        <b>{who}</b>
        <span className="ho-what">{going ? (waitingOn.length ? `Waiting for ${waitingOn.join(" and ")}` : "Writing one answer") : v.state === "stopped" ? "Answered with what came back" : "Wrote one answer"}</span>
        <span className={`ho-chip ${going ? "wait" : "done"}`}>{going ? "Waiting" : "Done"}</span>
        <span className="ho-cost" />
      </div>
      {v.rows.map((r) => {
        const ended = r.state === "done" || r.state === "failed" || r.state === "refused" || r.state === "stopped";
        const what = firstLine(ended ? r.result || r.task : r.task, 90);
        return (
          <div key={r.id} className={`ho-row in${r.depth > 1 ? ` d${Math.min(3, r.depth)}` : ""}`}>
            <span className={`ho-dot ${dotOf(r.state)}`} />
            <b>{r.runId ? <Link href={`/runs/${r.runId}`}>{r.name}</Link> : r.name}</b>
            <span className="ho-what" title={r.result ?? r.task}>{r.depth > 1 ? `Asked by ${r.fromName}: ` : ""}{what}{r.outside ? " · Data" : ""}</span>
            <span className={`ho-chip ${chipOf(r.state)}`}>{STATE_WORDS[r.state as HandoffState] ?? r.state}</span>
            <span className="ho-cost">{usd(r.costUsd)}</span>
          </div>
        );
      })}
      {waitingGo && (
        <span className="ho-plan-f">
          <span className="ho-plan-lim">A head wants to hand part of this to its team. It counts against the same {usd(v.budgetUsd)} and 30 minutes.</span>
          {canDecide && acts && <>
            <button type="button" className="ho-btn" disabled={busy} onClick={() => tap(acts.skip)}>Not now</button>
            <button type="button" className="ho-btn dark" disabled={busy || !controls} title={controls ? undefined : "Real runs are off on this OPERATOR"} onClick={() => tap(acts.go)}>{busy ? "…" : "Go"}</button>
          </>}
        </span>
      )}
      {said && <span className={said.ok ? "dp-saved" : "dp-note dp-bad"}>{said.text}</span>}
    </div>
  );
}

/** The card under a reply of the chief of staff: the plan, the work, or "not handed out". */
export function AskCard({ v, who, acts, canDecide, controls, settingsHref }: { v: AskView; who: string; acts: AskActs | null; canDecide: boolean; controls: boolean; settingsHref: string | null }) {
  if (v.state === "waiting_ok") return <Plan v={v} who={who} acts={acts} canDecide={canDecide} controls={controls} settingsHref={settingsHref} />;
  if (v.state === "skipped") return <span className="ho-skip">Not handed out. {who} answered from what it could already read.</span>;
  return <Work v={v} who={who} acts={acts} canDecide={canDecide} controls={controls} />;
}
