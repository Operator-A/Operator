"use client";
// The owner's Off / Ask me / Allow per agent on one tool row (connections at a glance slice 2, decided 2026-12-05), to
// the approved mockup's Gmail board: each agent that has the tool with a three-way picker (Off / Allow on a read-only
// tool), and "Give it to" for an agent that doesn't. A tap shows at once (useOptimistic) and the server action
// revalidates; anything that lets an agent do more asks for a confirm first, as the action says. Others see the words.
import Link from "next/link";
import { useOptimistic, useState, useTransition } from "react";
import { setRowUse } from "@/dashboard/actions";
import { Select } from "@/dashboard/components/select";
import { agentHref } from "@/dashboard/agent-href";

type Pick = "off" | "ask" | "allow";
export interface UseAgent { id: string; name: string; use: "off" | "ask" | "allow_undo" | "allow" }
const WORD: Record<Pick, string> = { off: "Off", ask: "Ask me", allow: "Allow" };
const asPick = (u: UseAgent["use"]): Pick => (u === "allow_undo" ? "allow" : u);
const asksConfirm = (r: { ok: boolean; text: string }) => !r.ok && /^Confirm first/.test(r.text);

export function UsePicker({ conn, server, tool, kind, uses, addable, canSet }: { conn: string; server: string | null; tool: string; kind: "write" | "read"; uses: UseAgent[]; addable: { id: string; name: string }[]; canSet: boolean }) {
  const opts: Pick[] = kind === "write" ? ["off", "ask", "allow"] : ["off", "allow"];
  const [busy, start] = useTransition();
  const [shown, pickNow] = useOptimistic(uses, (cur: UseAgent[], p: { id: string; name: string; use: Pick }) =>
    cur.some((u) => u.id === p.id) ? cur.map((u) => (u.id === p.id ? { ...u, use: p.use } : u)) : [...cur, { id: p.id, name: p.name, use: p.use }]);
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);
  const [ask, setAsk] = useState<{ id: string; name: string; use: Pick; text: string } | null>(null);
  const [add, setAdd] = useState("");

  const pick = (id: string, name: string, use: Pick, confirmed = false) => start(async () => {
    pickNow({ id, name, use });
    const r = await setRowUse(conn, server, tool, id, use, confirmed);
    if (asksConfirm(r)) { setAsk({ id, name, use, text: r.text.replace(/^Confirm first: this /, "") }); setNote(null); return; }
    setAsk(null); setNote(r);
    if (r.ok) setAdd("");
  });

  if (!canSet) {
    return shown.length ? (
      <div className="cx-agents">{shown.map((u) => <Link key={u.id} href={agentHref(u.id)} className="cx-agent"><b>{u.name}</b><span className={`t-${asPick(u.use) === "allow" ? "allow" : "ask"}`}>{WORD[asPick(u.use)]}</span></Link>)}</div>
    ) : <span className="cx-detail">No agent has it. The owner gives it here.</span>;
  }
  return (
    <div className="cx-use">
      {shown.length > 0 && (
        <div className="cx-agents">
          {shown.map((u) => (
            <span key={u.id} className="cx-agent on">
              <Link href={agentHref(u.id)}><b>{u.name}</b></Link>
              <span role="group" aria-label={`${u.name}: ${tool}`} className="cx-seg">
                {opts.map((o) => <button key={o} type="button" aria-pressed={asPick(u.use) === o} disabled={busy} onClick={() => asPick(u.use) !== o && pick(u.id, u.name, o)}>{WORD[o]}</button>)}
              </span>
            </span>
          ))}
        </div>
      )}
      {addable.length > 0 && (
        <div className="cx-add">
          <label htmlFor={`cx-add-${server}-${tool}`}>Give it to</label>
          <Select id={`cx-add-${server}-${tool}`} size="sm" title="Give it to" placeholder="Pick an agent" value={add} disabled={busy} onChange={setAdd} options={addable.filter((a) => !shown.some((u) => u.id === a.id)).map((a) => ({ value: a.id, label: a.name, icon: "bot" }))} />
          {add && opts.filter((o) => o !== "off").map((o) => {
            const a = addable.find((x) => x.id === add)!;
            return <button key={o} type="button" className="cx-btn" disabled={busy} onClick={() => pick(a.id, a.name, o)}>{WORD[o]}</button>;
          })}
        </div>
      )}
      {ask && (
        <div className="cx-confirm" role="alert">
          <span>This {ask.text}</span>
          <button type="button" className="cx-btn dark" disabled={busy} onClick={() => pick(ask.id, ask.name, ask.use, true)}>Yes, {WORD[ask.use]} for {ask.name}</button>
          <button type="button" className="cx-btn" disabled={busy} onClick={() => setAsk(null)}>Cancel</button>
        </div>
      )}
      {note && <span className={`cx-note${note.ok ? "" : " bad"}`} role="status">{note.text}</span>}
    </div>
  );
}
