"use client";
// Projects (docs/projects.md, slices 1 and 2): the parts that need the browser. The New project panel (the owner agent's
// line of who it hands tasks to follows the pick, and where it starts: Ask me or Watch), Add a task, Send back with a
// note, the budget and Pause/Finish menu, the mode switch with Go's confirm, and the phone's column chips over the board. Each tap is one server action; the page is redrawn by revalidatePath, never
// by a refresh from here. Following a new project to its page is a router.push of the address the action returns.
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { Modal, Toast, type Confirm } from "@/dashboard/components/client";
import type { ActionResult } from "@/dashboard/actions";
import type { OwnerChoice, Who } from "@/dashboard/projects";
import { changeBudget, changeMode, moveProject, newProject, newTask, sendBackProjectTask } from "@/dashboard/projectActions";
import { MODES, MODE_WORDS, MODE_START, type Mode } from "@/core/project-rules";

type Res = { ok: boolean; text: string; href?: string };

export function NewProjectPanel({ owners, goals, budget, closeHref }: { owners: OwnerChoice[]; goals: { id: string; label: string }[]; budget: number; closeHref: string }) {
  const router = useRouter();
  const [owner, setOwner] = useState(owners[0]?.id ?? "");
  const [mode, setMode] = useState<Mode>(MODE_START);
  const [toast, setToast] = useState<ActionResult | null>(null);
  const [busy, start] = useTransition();
  const reach = owners.find((o) => o.id === owner)?.reach ?? "";
  const submit = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const fd = new FormData(e.currentTarget);
    const s = (k: string) => String(fd.get(k) ?? "");
    start(async () => {
      let r: Res;
      try { r = await newProject({ title: s("title"), doneWhen: s("doneWhen"), owner: s("owner"), due: s("due"), budget: s("budget"), goal: s("goal"), mode }); }
      catch (err) { r = { ok: false, text: err instanceof Error ? err.message : "Something went wrong." }; }
      if (r.ok && r.href?.startsWith("/") && !r.href.startsWith("//")) router.push(r.href);
      else setToast(r);
    });
  };
  return (
    <section className="pj-panel" aria-label="New project">
      <form onSubmit={submit}>
        <div className="pj-panel-h"><h2>New project</h2><Link href={closeHref} className="pj-x" aria-label="Close">×</Link></div>
        <label>Name<input name="title" required maxLength={60} placeholder="Holiday gift box launch" /></label>
        <label>Done when<textarea name="doneWhen" required rows={2} maxLength={280} placeholder="The finish line, in a sentence" /></label>
        {owners.length ? (
          <>
            <label>Owner agent<select name="owner" value={owner} onChange={(e) => setOwner(e.target.value)}>{owners.map((o) => <option key={o.id} value={o.id}>{o.label}</option>)}</select></label>
            <span className="pj-hint">{reach}</span>
          </>
        ) : <span className="pj-hint">Seat an agent as chief of staff or a department head on the org chart first: one of them owns the project.</span>}
        <div className="pj-two-f">
          <label>Due<input name="due" type="date" /></label>
          <label>Budget<input name="budget" inputMode="decimal" defaultValue={`$${budget.toFixed(2)}`} /></label>
        </div>
        {goals.length > 0 && <label>Goal (optional)<select name="goal" defaultValue=""><option value="">None</option>{goals.map((g) => <option key={g.id} value={g.id}>{g.label}</option>)}</select></label>}
        <span className="pj-flabel">Starts at</span>
        <div className="pj-seg wide" role="radiogroup" aria-label="Starts at">
          {MODES.map((m) => <button key={m} type="button" role="radio" aria-checked={mode === m} className={mode === m ? "on" : m === "go" ? "off" : undefined} disabled={m === "go"} onClick={() => setMode(m)}>{MODE_WORDS[m]}</button>)}
        </div>
        <span className="pj-hint">Go is switched on later, from the project, with a confirm.</span>
        <span className="pj-sp" />
        <button type="submit" className="pj-submit" disabled={busy || !owners.length}>{busy ? "Creating…" : "Create project"}</button>
      </form>
      <Toast t={toast} onDone={() => setToast(null)} />
    </section>
  );
}

export function AddTask({ projectId, reach }: { projectId: string; reach: Who[] }) {
  const [open, setOpen] = useState(false);
  const [toast, setToast] = useState<ActionResult | null>(null);
  const [busy, start] = useTransition();
  const submit = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const form = e.currentTarget, fd = new FormData(form);
    const s = (k: string) => String(fd.get(k) ?? "");
    start(async () => {
      let r: Res;
      try { r = await newTask(projectId, { title: s("title"), doneWhen: s("doneWhen"), agent: s("agent"), due: s("due") }); }
      catch (err) { r = { ok: false, text: err instanceof Error ? err.message : "Something went wrong." }; }
      setToast(r);
      if (r.ok) { form.reset(); setOpen(false); }
    });
  };
  return (
    <>
      <button type="button" className="pj-add" onClick={() => setOpen((o) => !o)} aria-expanded={open}>+ Add a task</button>
      {open && (
        <div className="modal-bg" onClick={busy ? undefined : () => setOpen(false)}>
          <form className="modal pj-addf" role="dialog" aria-modal="true" aria-label="Add a task" onSubmit={submit} onClick={(e) => e.stopPropagation()}>
            <h3>Add a task</h3>
            <label>Task<input name="title" required maxLength={80} placeholder="Write the gift guide email" autoFocus /></label>
            <label>Done when<input name="doneWhen" maxLength={280} placeholder="A draft in Klaviyo with one subject line" /></label>
            <div className="pj-two-f">
              <label>Who<select name="agent" defaultValue={reach[0]?.id}>{reach.map((w, i) => <option key={w.id} value={w.id}>{w.name}{i === 0 ? " (owner)" : ""}</option>)}</select></label>
              <label>Due<input name="due" type="date" /></label>
            </div>
            <span className="pj-two"><button type="button" className="pj-btn" onClick={() => setOpen(false)} disabled={busy}>Cancel</button><button type="submit" className="pj-btn dark" disabled={busy}>{busy ? "Adding…" : "Add to To do"}</button></span>
          </form>
        </div>
      )}
      <Toast t={toast} onDone={() => setToast(null)} />
    </>
  );
}

export function SendBack({ taskId, projectId }: { taskId: string; projectId: string }) {
  const [open, setOpen] = useState(false);
  const [note, setNote] = useState("");
  const [toast, setToast] = useState<ActionResult | null>(null);
  const [busy, start] = useTransition();
  const go = () => start(async () => {
    let r: Res;
    try { r = await sendBackProjectTask(taskId, projectId, note); } catch (err) { r = { ok: false, text: err instanceof Error ? err.message : "Something went wrong." }; }
    setToast(r);
    if (r.ok) setOpen(false);
  });
  return (
    <>
      <button type="button" className="pj-btn" onClick={() => setOpen(true)} disabled={busy}>Send back</button>
      {open && (
        <div className="modal-bg" onClick={busy ? undefined : () => setOpen(false)}>
          <div className="modal pj-addf" role="dialog" aria-modal="true" aria-label="Send back" onClick={(e) => e.stopPropagation()}>
            <h3>Send it back?</h3>
            <label>A note for the next run (optional)<textarea rows={3} maxLength={280} value={note} onChange={(e) => setNote(e.target.value)} placeholder="What to change" autoFocus /></label>
            <span className="pj-two"><button type="button" className="pj-btn" onClick={() => setOpen(false)} disabled={busy}>Cancel</button><button type="button" className="pj-btn dark" onClick={go} disabled={busy}>{busy ? "Sending…" : "Send back"}</button></span>
          </div>
        </div>
      )}
      <Toast t={toast} onDone={() => setToast(null)} />
    </>
  );
}

/** The budget, and Pause, Resume, Finish and Drop. Owner only; a raise and a drop ask a confirm first. */
export function BudgetMenu({ projectId, state, budget, left }: { projectId: string; state: string; budget: number; left: number }) {
  const [open, setOpen] = useState(false);
  const [val, setVal] = useState(budget.toFixed(2));
  const [confirm, setConfirm] = useState<{ c: Confirm; run: () => Promise<Res> } | null>(null);
  const [toast, setToast] = useState<ActionResult | null>(null);
  const [busy, start] = useTransition();
  const live = state === "active" || state === "paused";
  const run = (f: () => Promise<Res>) => start(async () => {
    let r: Res;
    try { r = await f(); } catch (err) { r = { ok: false, text: err instanceof Error ? err.message : "Something went wrong." }; }
    setConfirm(null); setToast(r);
    if (r.ok) setOpen(false);
  });
  const saveBudget = () => {
    const next = Number(val.replace(/[$,\s]/g, ""));
    const f = () => changeBudget(projectId, val);
    if (Number.isFinite(next) && next > budget) setConfirm({ c: { title: `Raise the budget to $${next.toFixed(2)}?`, body: "The project’s tasks may spend up to the new budget. Each run is still held to its agent’s own daily and department budgets.", lines: [{ k: "Now", v: `$${budget.toFixed(2)}` }, { k: "Left", v: `$${left.toFixed(2)}` }], confirmLabel: "Raise it", kind: "dark" }, run: f });
    else run(f);
  };
  const move = (next: string, c?: Confirm) => (c ? setConfirm({ c, run: () => moveProject(projectId, next) }) : run(() => moveProject(projectId, next)));
  if (!live) return null;
  return (
    <span className="pj-menu">
      <button type="button" className="pj-add" onClick={() => setOpen((o) => !o)} aria-expanded={open} aria-label="Project settings">···</button>
      {open && (
        <div className="pj-pop" role="menu">
          <label>Budget<span className="pj-inrow"><input value={val} onChange={(e) => setVal(e.target.value)} inputMode="decimal" /><button type="button" className="pj-btn dark" onClick={saveBudget} disabled={busy}>Save</button></span></label>
          <span className="pj-hint">${left.toFixed(2)} left · $1 to $50</span>
          {state === "active" ? <button type="button" role="menuitem" onClick={() => move("paused")} disabled={busy}>Pause</button> : <button type="button" role="menuitem" onClick={() => move("active")} disabled={busy}>Resume</button>}
          <button type="button" role="menuitem" onClick={() => move("done", { title: "Finish this project?", body: "It moves to Done. Tasks still open stay as they are.", confirmLabel: "Finish", kind: "dark" })} disabled={busy}>Finish</button>
          <button type="button" role="menuitem" className="bad" onClick={() => move("dropped", { title: "Drop this project?", body: "It moves to Done as Dropped, and its To do tasks are dropped. A run in Doing stops at its next turn.", confirmLabel: "Drop it", kind: "danger" })} disabled={busy}>Drop</button>
        </div>
      )}
      {confirm && <Modal c={confirm.c} busy={busy} onCancel={() => setConfirm(null)} onGo={() => run(confirm.run)} />}
      <Toast t={toast} onDone={() => setToast(null)} />
    </span>
  );
}

/** The board's columns. On a phone one column shows at a time, picked with the chips above it; wide screens show all four. */
export function BoardCols({ counts, children }: { counts: { key: string; name: string; n: number }[]; children: React.ReactNode }) {
  const first = counts.find((c) => c.key === "check" && c.n > 0)?.key ?? "todo";
  const [col, setCol] = useState(first);
  return (
    <div className="pj-board" data-show={col}>
      <div className="pj-colpick" role="tablist" aria-label="Column">
        {counts.map((c) => <button key={c.key} type="button" role="tab" aria-selected={col === c.key} className={col === c.key ? "on" : undefined} onClick={() => setCol(c.key)}>{c.name} {c.n}</button>)}
      </div>
      {children}
    </div>
  );
}

/**
 * The mode switch in a project's header: Watch, Ask me, Go. Owner only. Go asks the mockup's confirm first: who the owner
 * agent may hand to, the budget left and the caps; nothing about what an agent may do changes.
 */
export function ModeSwitch({ projectId, mode, owner, canChange, controls, facts }: { projectId: string; mode: Mode; owner: string; canChange: boolean; controls: boolean; facts: { reach: string; left: string; caps: string } }) {
  const [confirm, setConfirm] = useState(false);
  const [toast, setToast] = useState<ActionResult | null>(null);
  const [busy, start] = useTransition();
  const run = (to: Mode) => start(async () => {
    let r: Res;
    try { r = await changeMode(projectId, to); } catch (err) { r = { ok: false, text: err instanceof Error ? err.message : "Something went wrong." }; }
    setConfirm(false); setToast(r);
  });
  const pick = (m: Mode) => (m === mode ? undefined : m === "go" ? setConfirm(true) : run(m));
  const tip = (m: Mode) => (!canChange ? "Only the owner changes the mode" : m === "go" && !controls ? "Real runs are off on this OPERATOR" : m === "watch" ? "You start each task" : m === "ask" ? `${owner} proposes, you tap Go` : `${owner} starts tasks inside the budget`);
  return (
    <>
      <div className="pj-seg" role="radiogroup" aria-label="Mode">
        {MODES.map((m) => <button key={m} type="button" role="radio" aria-checked={mode === m} className={mode === m ? "on" : undefined} disabled={busy || !canChange || (m === "go" && !controls && mode !== "go")} title={tip(m)} onClick={() => pick(m)}>{MODE_WORDS[m]}</button>)}
      </div>
      {confirm && (
        <div className="modal-bg" onClick={busy ? undefined : () => setConfirm(false)}>
          <div className="modal pj-go" role="dialog" aria-modal="true" aria-label="Switch to Go" onClick={(e) => e.stopPropagation()}>
            <h3>Let {owner} start tasks without asking?</h3>
            <div className="pj-go-rows">
              <div><span>Who it can hand to</span><b>{facts.reach}</b></div>
              <div><span>Budget left</span><b>{facts.left}</b></div>
              <div><span>At most</span><b>{facts.caps}</b></div>
            </div>
            <span className="pj-go-note">Emails, refunds and posts still come to you as cards at each agent’s Can do level. Out of budget or 3 failed runs drops it back to Ask me.</span>
            <span className="pj-two end"><button type="button" className="pj-btn" onClick={() => setConfirm(false)} disabled={busy}>Cancel</button><button type="button" className="pj-btn dark" onClick={() => run("go")} disabled={busy}>{busy ? "Switching…" : "Switch to Go"}</button></span>
          </div>
        </div>
      )}
      <Toast t={toast} onDone={() => setToast(null)} />
    </>
  );
}
