"use client";
// Connections › Claude tasks (docs/live-events.md, decided 2026-12-14), ported from the approved mockup: the card lists each
// task (its short routine id, repo, jobs, last start, Connected or Paused) with Edit (rename, new token, Forget), and the add
// form asks for a name, the Fire URL and the API token, with the line to paste into the task's instructions. Only the owner
// sees Add, Edit and Forget; the server actions check that again (asRole). A token is sent once and never shown again.
// Busy states use useTransition; each action revalidates the page, never a refresh (docs/speed.md).
import { useState, useTransition } from "react";
import type { ActionResult } from "@/dashboard/actions";
import { Toast } from "./client";

export interface TaskView { id: string; name: string; line: string; state: "on" | "paused" | "off" }
type Act<A extends unknown[]> = (...a: A) => Promise<ActionResult>;

const CHIP: Record<TaskView["state"], [string, string]> = { on: ["Connected", "ok"], paused: ["Paused", "warn"], off: ["Not connected", "off"] };

export function ClaudeTasks({ tasks, owner, line, caps, fromAgents, add, rename, newToken, forget }: {
  tasks: TaskView[]; owner: boolean; line: string; caps: string; fromAgents: number;
  add: Act<[string, string, string]>; rename: Act<[string, string]>; newToken: Act<[string, string, string]>; forget: Act<[string]>;
}) {
  const [adding, setAdding] = useState(owner && tasks.length === 0);
  const [editing, setEditing] = useState<string | null>(null);
  const [toast, setToast] = useState<ActionResult | null>(null);
  return (
    <>
      <section className="ct-card" aria-label="Claude tasks">
        <div className="ct-head">
          <span className="ct-sq" aria-hidden="true" />
          <div className="ct-what">
            <b>Claude tasks</b>
            <span>Scheduled tasks (routines) on your Claude account. A job step can start one with its own connectors and wait for what it sends back. It runs on your Claude plan, outside OPERATOR&apos;s approval cards.</span>
          </div>
          {owner && !adding && <button type="button" className="btn dark" onClick={() => setAdding(true)}>Add a Claude task</button>}
        </div>
        {tasks.length > 0 ? (
          <div className="ct-list">
            {tasks.map((t) => (
              <div key={t.id} className="ct-row">
                <div className="ct-top">
                  <span className="ct-name"><b>{t.name}</b><span>{t.line}</span></span>
                  <span className={`ct-chip ${CHIP[t.state][1]}`}>{CHIP[t.state][0]}</span>
                  {owner && <button type="button" className="btn outline sm" aria-expanded={editing === t.id} onClick={() => setEditing(editing === t.id ? null : t.id)}>{editing === t.id ? "Close" : "Edit"}</button>}
                </div>
                {owner && editing === t.id && <TaskEdit t={t} rename={rename} newToken={newToken} forget={forget} done={(r) => { setToast(r); if (r.ok) setEditing(null); }} />}
              </div>
            ))}
          </div>
        ) : (
          <p className="ct-empty">No Claude tasks yet.{owner ? " Add one to start it from a job step." : ""}</p>
        )}
        {tasks.length > 0 && (
          <span className="ct-note">
            {fromAgents > 0 ? `${fromAgents === 1 ? "One task" : `${fromAgents} tasks`} came over from your old agents. Rename them, or Forget one you don't use. ` : ""}{caps}
          </span>
        )}
      </section>
      {owner && adding && <AddTask line={line} add={add} cancel={tasks.length ? () => setAdding(false) : null} done={(r) => { setToast(r); if (r.ok) setAdding(false); }} />}
      <Toast t={toast} onDone={() => setToast(null)} />
    </>
  );
}

function TaskEdit({ t, rename, newToken, forget, done }: { t: TaskView; rename: Act<[string, string]>; newToken: Act<[string, string, string]>; forget: Act<[string]>; done: (r: ActionResult) => void }) {
  const [name, setName] = useState(t.name);
  const [routine, setRoutine] = useState("");
  const [token, setToken] = useState("");
  const [sure, setSure] = useState(false);
  const [busy, start] = useTransition();
  const run = (f: () => Promise<ActionResult>) => start(async () => done(await f()));
  return (
    <div className="ct-edit">
      <label className="ct-fl">Name in OPERATOR
        <span className="ct-inline"><input className="ct-inp" value={name} maxLength={60} onChange={(e) => setName(e.target.value)} />
          <button type="button" className="btn outline sm" disabled={busy || !name.trim() || name.trim() === t.name} onClick={() => run(() => rename(t.id, name))}>Rename</button></span>
      </label>
      <div className="ct-two">
        <label className="ct-fl">New Fire URL (or the trig_ id)<input className="ct-inp" value={routine} autoComplete="off" spellCheck={false} onChange={(e) => setRoutine(e.target.value)} placeholder="https://api.anthropic.com/v1/claude_code/routines/trig_…/fire" /></label>
        <label className="ct-fl">New API token<input className="ct-inp" type="password" value={token} autoComplete="off" onChange={(e) => setToken(e.target.value)} placeholder="sk-ant-oat01-…" /></label>
      </div>
      <div className="ct-acts">
        <button type="button" className="btn dark sm" disabled={busy || !routine.trim() || !token.trim()} onClick={() => run(async () => { const r = await newToken(t.id, routine, token); if (r.ok) setToken(""); return r; })}>{busy ? "Saving…" : "Save new token"}</button>
        <span className="ct-gap" />
        {sure ? (
          <>
            <span className="ct-warn">Forget {t.name}? OPERATOR deletes its token and can&apos;t start it again. Jobs that use it will block.</span>
            <button type="button" className="btn outline sm" disabled={busy} onClick={() => setSure(false)}>Keep it</button>
            <button type="button" className="btn danger sm" disabled={busy} onClick={() => run(() => forget(t.id))}>Forget</button>
          </>
        ) : <button type="button" className="btn danger sm" disabled={busy} onClick={() => setSure(true)}>Forget</button>}
      </div>
    </div>
  );
}

function AddTask({ line, add, cancel, done }: { line: string; add: Act<[string, string, string]>; cancel: (() => void) | null; done: (r: ActionResult) => void }) {
  const [name, setName] = useState("");
  const [routine, setRoutine] = useState("");
  const [token, setToken] = useState("");
  const [copied, setCopied] = useState(false);
  const [busy, start] = useTransition();
  // where the browser can't copy, the line stays on screen to select by hand
  const copy = () => { if (!navigator.clipboard) return; navigator.clipboard.writeText(line).then(() => { setCopied(true); window.setTimeout(() => setCopied(false), 2000); }).catch(() => {}); };
  return (
    <section id="add" className="ct-add" aria-label="Add a Claude task">
      <span className="ct-lab">Add a Claude task</span>
      <div className="ct-two">
        <label className="ct-fl">Name in OPERATOR<input className="ct-inp" value={name} maxLength={60} onChange={(e) => setName(e.target.value)} placeholder="Ad library scout" /></label>
        <label className="ct-fl">Fire URL (or the trig_ id)<input className="ct-inp" value={routine} autoComplete="off" spellCheck={false} onChange={(e) => setRoutine(e.target.value)} placeholder="https://api.anthropic.com/v1/claude_code/routines/trig_…/fire" /></label>
      </div>
      <label className="ct-fl">API token<input className="ct-inp" type="password" value={token} autoComplete="off" onChange={(e) => setToken(e.target.value)} placeholder="sk-ant-oat01-…" />
        <span className="ct-hint">Sealed in your vault. OPERATOR uses it only to start this task, and never shows it again.</span></label>
      <div className="ct-box">
        <b>Put this line in the task&apos;s instructions</b>
        <code>{line}</code>
        <div className="ct-acts"><button type="button" className="btn outline sm" onClick={copy}>{copied ? "Copied" : "Copy line"}</button><span className="ct-hint">Claude only acts on what OPERATOR sends when the task&apos;s own instructions say so.</span></div>
      </div>
      <details className="ct-how" open>
        <summary>Where to find the Fire URL and token</summary>
        <ol>
          <li>Open claude.ai/code/routines and click your task (or New).</li>
          <li>Menu next to its name, then Edit. Add the line above to Instructions, check the OPERATOR connector is on, Save changes.</li>
          <li>Edit again. In the Trigger row click +, then API. Copy the Fire URL.</li>
          <li>Click Generate token and copy it now: Claude shows it once.</li>
        </ol>
      </details>
      <div className="ct-acts end">
        {cancel && <button type="button" className="btn outline" disabled={busy} onClick={cancel}>Cancel</button>}
        <button type="button" className="btn dark" disabled={busy || !name.trim() || !routine.trim() || !token.trim()} onClick={() => start(async () => { const r = await add(name, routine, token); if (r.ok) { setToken(""); setName(""); setRoutine(""); } done(r); })}>{busy ? "Connecting…" : "Connect"}</button>
      </div>
    </section>
  );
}
