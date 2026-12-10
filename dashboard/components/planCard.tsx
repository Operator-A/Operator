"use client";
// One plan card for everything an agent plans and a person starts with Go (docs/handoffs.md, docs/projects.md): the
// chief of staff's or a head's hand-off plan in a chat (look "chat"), and a project owner agent's next tasks on the
// project page and in the Inbox (look "wide", the Projects mockup's plan card). Who does what, up to how much, and Go
// or Not now. The tap is the source's own server action; money is worked out in code on the server, this only draws it.
import { useState, useTransition } from "react";

type Res = { ok: boolean; text: string };
export interface PlanRow { id: string; name: string; init: string; av: string; seat?: string | null; task: string; doneWhen?: string | null }
export interface PlanCardProps {
  look: "chat" | "wide";
  /** "Ask me", or "Plan · Ask me". */
  chip: string;
  title: string;
  /** Under the title (wide): "Today 8:02 am · up to $0.80"; on a phone only `subShort` ("up to $0.80"). */
  sub?: string;
  subShort?: string;
  rows: PlanRow[];
  /** The line beside the buttons (chat): the limits. */
  limit?: React.ReactNode;
  go: (() => Promise<Res>) | null;
  skip: (() => Promise<Res>) | null;
  canDecide: boolean;
  controls: boolean;
  /** Under the card: a link, or why a person can't decide. */
  foot?: React.ReactNode;
}

export function PlanCard({ look, chip, title, sub, subShort, rows, limit, go, skip, canDecide, controls, foot }: PlanCardProps) {
  const [busy, start] = useTransition();
  const [said, setSaid] = useState<Res | null>(null);
  const tap = (f: (() => Promise<Res>) | null) => f && start(async () => {
    try { setSaid(await f()); } catch (e) { setSaid({ ok: false, text: e instanceof Error ? e.message : "That didn’t go through." }); }
  });
  const buttons = canDecide && go && skip ? <>
    <button type="button" className={look === "chat" ? "ho-btn" : "pj-pbtn"} disabled={busy || !!said?.ok} onClick={() => tap(skip)}>Not now</button>
    <button type="button" className={look === "chat" ? "ho-btn dark" : "pj-pbtn dark"} disabled={busy || !controls || !!said?.ok} title={controls ? undefined : "Real runs are off on this OPERATOR"} onClick={() => tap(go)}>{busy ? "…" : "Go"}</button>
  </> : null;
  const after = <>
    {said && <span className={said.ok ? "dp-saved" : "dp-note dp-bad"}>{said.text}</span>}
    {!canDecide && <span className="dp-note">An approver or owner taps Go.</span>}
    {foot}
  </>;
  if (look === "chat") return (
    <div className="ho-plan" role="group" aria-label={title}>
      <span className="ho-plan-h"><b>{title}</b><span className="ho-chip-ask">{chip}</span></span>
      {rows.map((r, i) => (
        <div key={r.id} className={`ho-task${i === 0 ? " first" : ""}`}>
          <span className={`ho-av ${r.av}`}>{r.init}</span>
          <span className="ho-task-t"><b>{r.name}</b>{r.seat && <span className="ho-seat"> · {r.seat}</span>}<br />{r.task}</span>
        </div>
      ))}
      <span className="ho-plan-f">{limit && <span className="ho-plan-lim">{limit}</span>}{buttons}</span>
      {after}
    </div>
  );
  return (
    <section className="pj-plan" aria-label={title}>
      <span className="pj-plan-h">
        <span className="pj-plan-chip">{chip.split(" · ")[0]}{chip.includes(" · ") && <span className="pj-plan-more"> · {chip.split(" · ").slice(1).join(" · ")}</span>}</span>
        <b>{title}</b>
        {sub && <span className="pj-plan-sub"><span className="pj-plan-long">{sub}</span>{subShort && <span className="pj-plan-short">{subShort}</span>}</span>}
      </span>
      <div className="pj-plan-rows">
        {rows.map((r) => (
          <div key={r.id} className="pj-plan-row">
            <span className={`pj-av ${r.av}`} aria-hidden="true">{r.init}</span>
            <span className="pj-plan-t"><b>{r.name}: {r.task}</b>{r.doneWhen && <span>Done when: {r.doneWhen}</span>}</span>
          </div>
        ))}
      </div>
      {buttons && <span className="pj-plan-b">{buttons}</span>}
      {(said || !canDecide || foot) && <span className="pj-plan-after">{after}</span>}
    </section>
  );
}
