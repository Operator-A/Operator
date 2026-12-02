"use client";
// A business's own packs (packs slice 6): Download and Remove on an own pack's page, and the pieces the Export page and
// the Packs page's Add from a file share (exportPage.tsx, packMarket.tsx). Every check runs on the server, in code
// (core/pack-upload-rules.ts, core/pack-export-rules.ts), through owner-only server actions (dashboard/packActions.ts);
// this side only holds what the owner typed and hands back the file.
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import type { PackPreview } from "@/core/pack-export-rules";

/** Hands the browser a file to save. */
export function download(name: string, text: string) {
  const url = URL.createObjectURL(new Blob([text], { type: "application/json" }));
  const a = document.createElement("a");
  a.href = url; a.download = name; a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export const Lines = ({ good, lines }: { good?: boolean; lines: string[] }) => (
  <div className={`pf-lines${good ? " good" : ""}`}>{lines.map((l) => <div key={l}><i aria-hidden="true">{good ? "✓" : "✕"}</i><span>{l}</span></div>)}</div>
);

/**
 * What a pack holds, in words: its seats top-down, its agents, when it runs or its chains, what it may ask to do, its
 * goals and Overview. The Export page shows it for the file being made, and the Packs page for a file being added
 * ("Pages instead of drawers" slices 4 and 5).
 */
export function PackHolds({ p }: { p: PackPreview }) {
  return (
    <>
      <div className="xpg-blk"><span className="pk-h6">{p.kind === "agent" ? "The seat it fills" : "Seats"}</span>
        <ul className="xpg-seats">{p.seats.map((x, i) => <li key={i} style={{ marginLeft: Math.min(x.depth, 4) * 16 }}><b>{x.title}</b><span>{x.who}</span></li>)}</ul></div>
      <div className="xpg-blk"><span className="pk-h6">{p.agents.length === 1 ? "Agent" : `${p.agents.length} agents`}, with their instructions</span>
        {p.agents.length ? <ul className="xpg-list">{p.agents.map((a, i) => <li key={i}><b>{a.name}</b> · {a.role}</li>)}</ul> : <span className="xpg-none">None: every seat is open.</span>}</div>
      {p.kind === "agent"
        ? <div className="xpg-blk"><span className="pk-h6">When it runs</span><ul className="xpg-list">{p.chains.map((c) => <li key={c}>{c}</li>)}</ul></div>
        : <div className="xpg-blk"><span className="pk-h6">Chains, installed off</span>{p.chains.length ? <ul className="xpg-list">{p.chains.map((c, i) => <li key={i}>{c}</li>)}</ul> : <span className="xpg-none">None.</span>}</div>}
      {p.suggests.length > 0 && <div className="xpg-blk"><span className="pk-h6">Offered as Can do, off until an approver turns it on</span><ul className="xpg-list">{p.suggests.map((c) => <li key={c}>{c}</li>)}</ul></div>}
      {p.goals.length > 0 && <div className="xpg-blk"><span className="pk-h6">Goals</span><ul className="xpg-list">{p.goals.map((g, i) => <li key={i}>{g}</li>)}</ul></div>}
      {p.overview && <div className="xpg-blk"><span className="pk-h6">Overview</span><span className="xpg-none">Its Overview layout.</span></div>}
    </>
  );
}

/** Download and Remove on an own pack's page. Remove takes the file out; anything added from it stays. */
export function OwnPackTools({ id, file, body, owner, remove }: { id: string; file: string; body: string; owner: boolean; remove: (id: string) => Promise<{ ok: boolean; text: string; href?: string }> }) {
  const router = useRouter();
  const [sure, setSure] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [busy, start] = useTransition();
  const go = () => start(async () => {
    const r = await remove(id).catch((e: unknown) => ({ ok: false, text: e instanceof Error ? e.message : "Something went wrong.", href: undefined }));
    if (r.ok && r.href) router.push(r.href); else setMsg(r.text);
  });
  return (
    <>
      <span className="pm-row pf-tools">
        <button type="button" className="dp-btn" onClick={() => download(file, body)}>Download</button>
        {owner && !sure && <button type="button" className="dp-btn pf-red" onClick={() => setSure(true)}>Remove from your packs</button>}
        {owner && sure && <button type="button" className="dp-btn pf-red" disabled={busy} onClick={go}>{busy ? "Removing…" : "Remove it"}</button>}
      </span>
      {(sure || msg) && <span className="pm-note" role="status">{msg ?? "Departments and agents you already added from it stay."}</span>}
    </>
  );
}
