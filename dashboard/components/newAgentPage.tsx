"use client";
// The New agent page (card 420, docs/department-pages.md "Pages instead of drawers" slice 2): an agent built on the
// page an agent lives on, not a blank drawer. The hero takes its name, role and job in the places an agent's page
// shows them; below, what it does (runs on, reads, can do, a good result) and when and where it works (when it
// runs, where it sits, its daily budget), every part open at once because nothing is set yet. Create sends the form
// to one server action (createAgentByHand), which checks it all again and makes the agent off duty as v1; the
// address then becomes that agent's own page.
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState, useTransition } from "react";
import type { NewAgentData } from "@/dashboard/agentPage";
import { NEW_LIMITS } from "@/dashboard/new-agent-rules";
import type { RunsOnChoice } from "@/dashboard/runs-on-rules";
import { agentHref } from "@/dashboard/agent-page-rules";
import { RoutineFields, RunsOnPicker } from "./runsOn";
import { ChipMark, Mark } from "./mark";
import type { Crumb } from "./agentPage";

type Result = { ok: boolean; text: string; agentId?: string };

const DAY_KEYS = [1, 2, 3, 4, 5, 6, 0];
const DAY_LETTER = ["S", "M", "T", "W", "T", "F", "S"];
const DAY_NAME = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const BACK = <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M15 18l-6-6 6-6" /></svg>;
/** The model field's value while it runs as a Claude routine; every other value is a model id. */
const ROUTINE = "routine";
/** The seat select's value for a new seat under the head. */
const NEW_SEAT = "new";
/** The department select's value for no department. */
const NONE = "";

export function NewAgentPage({ d, controls, create, crumbs, back, hue }: {
  d: NewAgentData; controls: boolean;
  create: (form: unknown, tryIt: boolean) => Promise<Result>;
  /** Where it was opened from (a department and its Agents, or Company), and the phone's back button. */
  crumbs: Crumb[]; back: Crumb;
  hue: string;
}) {
  const router = useRouter();
  const [toast, setToast] = useState<string | null>(null);
  const [busy, start] = useTransition();
  const firstModel = d.models.find((m) => m.ready)?.id ?? d.models[0]?.id ?? "";
  const firstDept = d.deptId ?? NONE;
  const spotFor = (dept: string) => { const s = d.places.find((p) => p.id === dept)?.spots[0]; return s ? s.seatId ?? NEW_SEAT : ""; };
  const [f, setF] = useState({
    name: "", role: "", summary: "", job: "", good: "", model: firstModel, routineId: "", routineKey: "",
    tools: [] as string[], when: "manual" as "manual" | "schedule" | "after",
    days: [1, 2, 3, 4, 5], time: "09:00", after: d.follow.find((o) => o.when)?.id ?? "", pass: true,
    dept: firstDept, spot: spotFor(firstDept), budget: d.budget.toFixed(2),
  });
  const [later, setLater] = useState(false);
  const set = (p: Partial<typeof f>) => setF((x) => ({ ...x, ...p }));
  const toggleTool = (id: string) => setF((x) => ({ ...x, tools: x.tools.includes(id) ? x.tools.filter((t) => t !== id) : [...x.tools, id] }));
  useEffect(() => { if (!toast) return; const t = setTimeout(() => setToast(null), 4200); return () => clearTimeout(t); }, [toast]);

  const routine = f.model === ROUTINE;
  const model = d.models.find((m) => m.id === f.model);
  const place = d.places.find((p) => p.id === f.dept);
  const spots = place?.spots ?? [];
  const prev = d.follow.find((o) => o.id === f.after);
  const missing = !f.name.trim() ? "Give it a name, a one-line summary and a job to create it." : !f.summary.trim() ? "Say what it does in one line to create it." : !f.job.trim() ? "Give it a job to create it."
    : routine ? (!f.routineId.trim() !== !f.routineKey.trim() ? "Paste both the routine trigger id and its key, or neither for now." : null)
    : !f.tools.some((t) => d.reads.some((r) => r.id === t)) ? "Pick at least one thing it reads." : null;
  const blocked = busy || !!missing || (f.dept !== NONE && !f.spot);
  const choice: RunsOnChoice = routine ? { on: "claude" } : { on: "operator", model: f.model };
  const where = f.dept === NONE ? "Not in a department" : place?.head ? `In ${place.name} · reports to ${place.head}` : `In ${place?.name ?? "a department"}`;

  function submit(tryIt: boolean) {
    start(async () => {
      try {
        const r = await create({
          name: f.name, role: f.role, summary: f.summary, job: f.job, good: f.good,
          runsOn: routine ? { on: "claude", ...(f.routineId.trim() ? { routine: { routine: f.routineId, token: f.routineKey } } : {}) } : { on: "operator", model: f.model },
          tools: routine ? [] : f.tools,
          start: f.when === "schedule" ? { kind: "schedule", days: f.days, time: f.time } : f.when === "after" ? { kind: "after", agentId: f.after, passAlong: f.pass } : { kind: "manual" },
          place: f.dept ? { deptId: f.dept, seatId: f.spot === NEW_SEAT || !f.spot ? null : f.spot } : null,
          budget: Number(f.budget),
        }, tryIt);
        setToast(r.text);
        // the page it was made on becomes its own page
        if (r.ok && r.agentId) router.replace(agentHref(r.agentId));
      } catch (e) { setToast(e instanceof Error ? e.message : "Something went wrong."); }
    });
  }

  return (
    <div className="apg apn dp-tok" style={{ "--hue": hue } as React.CSSProperties}>
      <div className="apg-top">
        <Link href={back.href} className="apg-back" aria-label={`Back to ${back.label}`}>{BACK}</Link>
        <span className="apg-top-t">New agent</span>
        <nav aria-label="Breadcrumb" className="apg-crumb">
          {crumbs.map((c) => <span key={c.href}><Link href={c.href}>{c.label}</Link><span aria-hidden="true">/</span></span>)}
          <span className="me">New agent</span>
        </nav>
      </div>

      <section className="apg-hero" aria-label="New agent">
        <div className="apg-blob" aria-hidden="true" />
        <div className="apg-id">
          <div className="apg-av" aria-hidden="true">+</div>
          <div className="apg-nm">
            <div className="apn-nm1">
              <input className="apn-name" aria-label="Name" placeholder="Name it" maxLength={NEW_LIMITS.name} value={f.name} onChange={(e) => set({ name: e.target.value })} autoFocus />
              <input className="apn-role" aria-label="Role" placeholder="What’s its role?" maxLength={NEW_LIMITS.role} value={f.role} onChange={(e) => set({ role: e.target.value })} />
            </div>
            <input className="apn-line" aria-label="What it does, in one line" placeholder="What it does, in one line. Shown under its name." maxLength={NEW_LIMITS.summary} value={f.summary} onChange={(e) => set({ summary: e.target.value })} />
            <textarea className="apn-job" aria-label="Job" maxLength={NEW_LIMITS.job} placeholder="Its job, in your words. It works from this on every run." value={f.job} onChange={(e) => set({ job: e.target.value })} />
          </div>
          <div className="apg-acts"><span className="apn-pill">Lands off duty</span></div>
        </div>
        <div className="apn-sum">
          <span>{routine ? "Runs in Claude" : model ? `Runs on ${model.label}` : "Pick what it runs on"}</span>
          <span>{f.when === "schedule" ? "On a schedule" : f.when === "after" ? `After ${prev?.name ?? "another agent"}` : "When you press Run now"}</span>
          <span>{where}</span>
        </div>
      </section>

      <div className="apg-cols">
        <section className="apg-work" aria-labelledby="apn-what-h">
          <h2 id="apn-what-h">What it does</h2>
          <div className="apg-card">
            <div className="apg-part">
              <div className="apg-part-h"><b id="apn-ro-l">Runs on</b></div>
              <div className="apg-ed">
                <RunsOnPicker labelId="apn-ro-l" models={d.models} marks={d.marks} disabled={busy} value={choice}
                  onChange={(v) => set(v.on === "claude" ? { model: ROUTINE } : { model: v.model })} />
                <span className="dp-note">Models run in OPERATOR, with its reads, approval cards and caps. A Claude routine runs in your Claude account.</span>
                {routine && <>
                  <span className="lbl">Its Claude routine</span>
                  <RoutineFields name={f.name} value={{ routine: f.routineId, token: f.routineKey }} disabled={busy} onChange={(v) => set({ routineId: v.routine, routineKey: v.token })} />
                  <span className="dp-note">Or leave both empty and paste them on its page later. Nothing runs until it is connected.</span>
                </>}
              </div>
            </div>

            {!routine && (
              <div className="apg-part">
                <div className="apg-part-h"><b>Reads</b><span className="apn-cnt">{f.tools.filter((t) => d.reads.some((r) => r.id === t)).length} picked</span></div>
                <div className="apg-ed">
                  <div className="picker">
                    {d.reads.map((r) => <button key={r.id} type="button" aria-pressed={f.tools.includes(r.id)} onClick={() => toggleTool(r.id)}>{f.tools.includes(r.id) ? "✓ " : ""}<ChipMark m={r.conn ? d.marks[r.conn] : undefined} />{r.label}</button>)}
                  </div>
                  {!d.reads.length && <span className="dp-note">Nothing connected to read yet. <Link href="/connections">Connect a tool</Link> first.</span>}
                  <span className="dp-note">Only tools you have connected. Notion pages and other agents’ results are added on its page once it exists.</span>
                </div>
              </div>
            )}

            {!routine && (
              <div className="apg-part">
                <div className="apg-part-h"><b>Can do, with your OK</b></div>
                <div className="apg-ed">
                  {d.canBy.shown.length > 0 && (
                    <div className="ag-tools">
                      {d.canBy.shown.map((g) => {
                        const on = g.items.filter((c) => f.tools.includes(c.id)).length;
                        return (
                          <div key={g.conn} className={`ag-tool${g.items.length > 3 ? " wide" : ""}`}>
                            <div className="ag-tool-h">{d.marks[g.conn] && <Mark m={d.marks[g.conn]} size="m" />}<div><b>{g.name}</b><small>Connected</small></div><span className="cnt">{on} of {g.items.length} on</span></div>
                            <div className="ag-acts">
                              {g.items.map((c) => c.allow
                                ? <a key={c.id} className="ag-act allow" href={c.allow} title="Opens Shopify to allow it. What you typed here isn’t kept."><i /><span>{c.label}<small>Allow it in Shopify first</small></span></a>
                                : <button key={c.id} type="button" className="ag-act" aria-pressed={f.tools.includes(c.id)} disabled={!c.ready} title={c.why} onClick={() => toggleTool(c.id)}><i /><span>{c.label}</span></button>)}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                  {!d.canBy.shown.length && <span className="apg-txt">No connected tool has actions yet. It can only report.</span>}
                  {d.canBy.later.length > 0 && (
                    <div className="ag-later">
                      <button type="button" className="ag-later-h" aria-expanded={later} onClick={() => setLater((x) => !x)}>{d.canBy.later.length} more {d.canBy.later.length === 1 ? "tool" : "tools"}, not connected yet<span aria-hidden="true">{later ? "–" : "+"}</span></button>
                      {later && d.canBy.later.map((g) => <div key={g.conn} className="ag-lrow"><span><b>{g.name}</b> · {g.items.map((c) => c.label).join(", ")}</span><Link className="ag-lnk" href={`/connections?c=${encodeURIComponent(g.conn)}`}>Connect</Link></div>)}
                    </div>
                  )}
                  <span className="dp-note">Each is a draft you approve. Starts with nothing on; only an approver can turn these on, checked again on the server.</span>
                </div>
              </div>
            )}

            {!routine && (
              <div className="apg-part">
                <div className="apg-part-h"><b>A good result</b><span className="apn-cnt">Optional</span></div>
                <div className="apg-ed">
                  <textarea aria-label="What a good result looks like" maxLength={NEW_LIMITS.good} placeholder="Say what a good result looks like, and it checks its work against it." value={f.good} onChange={(e) => set({ good: e.target.value })} />
                </div>
              </div>
            )}
          </div>
        </section>

        <section className="apg-how" aria-labelledby="apn-when-h">
          <h2 id="apn-when-h">When and where</h2>
          <div className="apg-card">
            <div className="apg-part">
              <div className="apg-part-h"><b>When it runs</b></div>
              <div className="apg-ed">
                <div role="radiogroup" aria-label="When it runs" className="apg-radios">
                  <label className={f.when === "schedule" ? "on" : ""}><input type="radio" name="apn-when" checked={f.when === "schedule"} onChange={() => set({ when: "schedule" })} />On a schedule</label>
                  {f.when === "schedule" && (
                    <div className="apg-sched">
                      <div className="days">{DAY_KEYS.map((k) => <button key={k} type="button" aria-label={DAY_NAME[k]} aria-pressed={f.days.includes(k)} onClick={() => set({ days: f.days.includes(k) ? f.days.filter((x) => x !== k) : [...f.days, k] })}>{DAY_LETTER[k]}</button>)}</div>
                      <div className="row2"><label htmlFor="apn-time" className="dp-note">at</label><input type="time" id="apn-time" step={900} value={f.time} onChange={(e) => set({ time: e.target.value })} /></div>
                    </div>
                  )}
                  <label className={f.when === "after" ? "on" : ""}><input type="radio" name="apn-when" checked={f.when === "after"} disabled={!d.follow.some((o) => o.when)} onChange={() => set({ when: "after" })} />After another agent finishes</label>
                  {f.when === "after" && (
                    <div className="apg-sched ag-follow">
                      <select aria-label="Agent it runs after" value={f.after} onChange={(e) => set({ after: e.target.value })}>
                        {d.follow.map((o) => <option key={o.id} value={o.id} disabled={!o.when}>{o.name}{o.when ? ` · ${o.when}` : " · no schedule yet"}</option>)}
                      </select>
                      <label className="ag-check"><input type="checkbox" checked={f.pass} onChange={(e) => set({ pass: e.target.checked })} />Pass its summary along</label>
                      {prev && <div className="ag-chain"><span className="ag-chain-n"><span className="nd">{prev.when ? `${prev.when} · ${prev.name}` : prev.name}</span></span><span className="ag-chain-n"><span className="ar" aria-hidden="true">→</span><span className="nd me">{f.name.trim() || "New agent"}</span></span></div>}
                    </div>
                  )}
                  <label className={f.when === "manual" ? "on" : ""}><input type="radio" name="apn-when" checked={f.when === "manual"} onChange={() => set({ when: "manual" })} />Only when you press Run now</label>
                </div>
                <span className="dp-note">A chain holds up to 8 agents. Nothing starts until you put it on duty.</span>
              </div>
            </div>

            <div className="apg-part">
              <div className="apg-part-h"><b>Where it sits</b></div>
              <div className="apg-ed">
                <select aria-label="Department" value={f.dept} onChange={(e) => set({ dept: e.target.value, spot: spotFor(e.target.value) })}>
                  {d.places.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
                  <option value={NONE}>No department</option>
                </select>
                {f.dept !== NONE && (
                  <select aria-label="Seat" value={f.spot} onChange={(e) => set({ spot: e.target.value })} disabled={!spots.length}>
                    {spots.length ? spots.map((p) => <option key={p.seatId ?? NEW_SEAT} value={p.seatId ?? NEW_SEAT}>{p.label}</option>) : <option value="">No room in this department</option>}
                  </select>
                )}
                <span className="dp-note">{f.dept === NONE ? "It shows under Not in a department on Company." : place?.head ? `Reports to ${place.head} (${place.name}).` : `In ${place?.name ?? "this department"}.`}</span>
              </div>
            </div>

            <div className="apg-part">
              <div className="apg-part-h"><b>Daily AI budget</b></div>
              <div className="apg-ed">
                <div className="row2"><span>$</span><input type="number" aria-label="Daily AI budget, in dollars" min={0} max={d.ceiling} step={0.05} value={f.budget} onChange={(e) => set({ budget: e.target.value })} style={{ width: 110 }} /><span className="dp-note">a day, up to ${d.ceiling}</span></div>
              </div>
            </div>
          </div>
        </section>
      </div>

      <div className="apn-bar">
        <span className="dp-note">{missing ?? "Created off duty as version 1. You put it on duty after a try."}</span>
        <Link href={back.href} className="dp-btn">Cancel</Link>
        <button type="button" className={`dp-btn${routine || !controls ? " dark" : ""}`} disabled={blocked} onClick={() => submit(false)}>{busy ? "Creating…" : "Create"}</button>
        {!routine && controls && <button type="button" className="dp-btn dark" disabled={blocked} onClick={() => submit(true)}>Create and try once</button>}
      </div>
      <div className={`apg-toast${toast ? " on" : ""}`} role="status">{toast}</div>
    </div>
  );
}
