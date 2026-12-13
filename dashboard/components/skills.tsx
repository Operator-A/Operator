"use client";
// Skills library (docs/skills.md, skills library slice 1), ported from the approved mockup's boards: the Skills page (search,
// the All · Yours · Built-in · Community chips and a roomy grid of skill cards; a list on the phone), one skill's page (its
// steps with Edit, Uses with a hint when an agent with it can't use a tool, Agents with it switches, How it's going and
// Versions with Go back) and an agent's Skills tab (its skills with switches, and Add a skill from the library). Every
// change goes through dashboard/skillActions.ts, owner only; the server redraws the page, the client never refreshes it.
import Link from "next/link";
import { useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Toast } from "./client";
import { SKILL_CAPS, type SkillFilter } from "@/core/skill-rules";
import { leftWords, parseSkillMd, type MdImport } from "@/core/skill-md-rules";
import type { AgentSkillsView, BrowseCard, BrowseView, LibraryView, SkillView, SuggestionCard, ToolChoice } from "@/dashboard/skills";
import { Select } from "@/dashboard/components/select";
import { agentHref } from "@/dashboard/agent-href";

type Result = { ok: boolean; text: string; href?: string };
type Words = { title: string; when: string; steps: string; uses: string[] };

const FILTERS: [SkillFilter, string][] = [["all", "All"], ["own", "Yours"], ["builtin", "Built-in"], ["community", "Community"]];
const match = (q: string, ...texts: string[]) => !q.trim() || texts.some((t) => t.toLowerCase().includes(q.trim().toLowerCase()));

function Switch({ on, label, busy, onFlip }: { on: boolean; label: string; busy: boolean; onFlip: (() => void) | null }) {
  return (
    <button type="button" role="switch" className={`sk-sw${on ? " on" : ""}`} aria-checked={on} aria-label={label} disabled={busy || !onFlip} onClick={onFlip ?? undefined}><span /></button>
  );
}

/** Taps with a busy state and the shared toast; a result with an address opens it. */
function useTaps() {
  const [busy, start] = useTransition();
  const [toast, setToast] = useState<Result | null>(null);
  const router = useRouter();
  const go = (fn: () => Promise<Result>, after?: (r: Result) => void) => start(async () => {
    try { const r = await fn(); setToast(r); after?.(r); if (r.ok && r.href) router.push(r.href); } catch (e) { setToast({ ok: false, text: e instanceof Error ? e.message : String(e) }); }
  });
  return { busy, go, toastEl: <Toast t={toast} onDone={() => setToast(null)} /> };
}

// ---- Suggestions (slice 2): a new skill or a change, waiting for the owner's Keep

function Suggestion({ s, busy, keep, discard, run }: { s: SuggestionCard; busy: boolean; keep: ((id: string) => Promise<Result>) | null; discard: ((id: string) => Promise<Result>) | null; run: (fn: () => Promise<Result>) => void }) {
  return (
    <div className="sk-sug">
      <span className="sk-sug-top"><span className={`sk-sug-chip ${s.kind}`}>{s.kind === "new" ? "New skill" : s.keep.replace(/^Keep as /, "Change to ")}</span><span>{s.meta}</span>{s.outside && <span className="sk-sug-out">From outside</span>}</span>
      <b className="sk-sug-t">{s.title}</b>
      {s.kind === "new" ? <span className="sk-sug-p">{s.preview}</span> : (
        <span className="sk-diff">{s.diff.map((l, i) => <span key={i} className={l.kind}>{l.text}</span>)}</span>
      )}
      {keep && discard && <span className="sk-sug-act"><button type="button" className="sk-btn" disabled={busy} onClick={() => run(() => discard(s.id))}>Discard</button><button type="button" className="sk-btn dark" disabled={busy} onClick={() => run(() => keep(s.id))}>{s.keep}</button></span>}
    </div>
  );
}

// ---- The Skills page

export function SkillsLibrary({ v, filter: f0, owner, act }: { v: LibraryView; filter: SkillFilter; owner: boolean; act: { keep: (id: string) => Promise<Result>; discard: (id: string) => Promise<Result> } | null }) {
  const { busy, go, toastEl } = useTaps();
  const [q, setQ] = useState("");
  const [f, setF] = useState<SkillFilter>(f0);
  const pick = (x: SkillFilter) => {
    setF(x);
    const l = window.location, p = new URLSearchParams(l.search);
    if (x === "all") p.delete("show"); else p.set("show", x);
    window.history.replaceState(window.history.state, "", `${l.pathname}${p.toString() ? `?${p}` : ""}`);
  };
  const shown = useMemo(() => v.skills.filter((s) => (f === "all" || s.src === f) && match(q, s.title, s.when)), [v.skills, f, q]);
  return (
    <div className="dp sk">
      <header className="sk-head">
        <span className="sk-hl"><h1>Skills</h1><span>How your agents do a task. Switch a skill on for the agents that should use it.</span></span>
        <span className="sk-sp" />
        {!v.missing && <Link href="/skills/browse" className="sk-btn sk-browse">Browse more</Link>}
        {owner && !v.missing && <Link href="/skills/new" className="sk-btn dark">+ New skill</Link>}
      </header>

      {v.missing ? <section className="sk-card sk-empty">Skills aren’t set up yet: the database needs its skills tables. Nothing else changes until then.</section> : (
        <>
          {v.waiting.length > 0 && (
            <section className="sk-card sk-sugs" aria-label="Suggested by your team">
              <span className="sk-ch"><b>Suggested by your team</b><span>Nothing loads until you keep it · drops off after 14 days</span></span>
              <div className="sk-sug-grid">{v.waiting.map((s) => <Suggestion key={s.id} s={s} busy={busy} keep={owner ? act?.keep ?? null : null} discard={owner ? act?.discard ?? null : null} run={(fn) => go(fn)} />)}</div>
            </section>
          )}
          <div className="sk-bar">
            <label className="sk-search"><span className="sk-sr">Search skills</span><input type="search" placeholder="Search skills" value={q} onChange={(e) => setQ(e.target.value)} /></label>
            <div className="sk-filters" role="group" aria-label="Show">
              {FILTERS.map(([id, label]) => <button key={id} type="button" aria-pressed={f === id} className={f === id ? "on" : ""} onClick={() => pick(id)}>{label}</button>)}
            </div>
            <span className="sk-sp" />
            <span className="sk-count">{v.skills.length} skill{v.skills.length === 1 ? "" : "s"} · {v.cap} at most</span>
          </div>

          {v.skills.length === 0 ? (
            <section className="sk-card sk-empty">
              <b>No skills yet.</b>
              <span>A skill is a written way to do a task: a title, when to use it and the steps. Write one, then switch it on for the agents that should follow it.</span>
              {owner && <Link href="/skills/new" className="sk-btn dark">+ New skill</Link>}
            </section>
          ) : shown.length === 0 ? <section className="sk-card sk-empty">No skills match.</section> : (
            <div className="sk-grid">
              {shown.map((s) => (
                <Link key={s.id} href={`/skills/${s.id}`} className="sk-tile">
                  <span className="sk-tile-top"><span className={`sk-src ${s.src}`}>{s.srcWord}</span><span className="sk-v">v{s.v}</span>{s.next && <span className="sk-src builtin sk-out">v{s.next} out</span>}</span>
                  <b className="sk-tile-t">{s.title}</b>
                  <span className="sk-tile-w">{s.when}</span>
                  <span className="sk-tile-foot">
                    <span className="sk-avs">{s.agents.slice(0, 4).map((a) => <span key={a.id} title={a.name} className={`pj-av s t${a.tint}`}>{a.init}</span>)}</span>
                    <span className="sk-on">{s.onWords}</span>
                    <span className="sk-sp" />
                    <span className="sk-uses">{s.uses}</span>
                  </span>
                </Link>
              ))}
            </div>
          )}
          <Link href="/skills/browse" className="sk-browse-link">Browse built-in and community ›</Link>
        </>
      )}
      {toastEl}
    </div>
  );
}

// ---- Browse more (slice 3): built-in and community skills, and Import a SKILL.md; each lands on for no one

const TABS: ["built" | "comm", string][] = [["built", "Built-in"], ["comm", "Community"]];

export function SkillsBrowse({ v, owner, act }: { v: BrowseView; owner: boolean; act: { add: (from: "builtin" | "community", id: string) => Promise<Result>; imp: (text: string) => Promise<Result> } | null }) {
  const { busy, go, toastEl } = useTaps();
  const [tab, setTab] = useState<"built" | "comm">("built");
  const [imp, setImp] = useState<{ name: string; size: string; text: string; read: { ok: MdImport } | { problem: string } } | null>(null);
  const [importing, setImporting] = useState(false);
  const [open, setOpen] = useState<string | null>(null);
  const cards: BrowseCard[] = tab === "built" ? v.built : v.comm;
  const pickFile = (f: File | undefined) => {
    if (!f) return;
    f.text().then((text) => setImp({ name: f.name, size: f.size < 1024 ? `${f.size} B` : `${(f.size / 1024).toFixed(1)} KB`, text, read: parseSkillMd(text) }), () => setImp(null));
  };
  const line = tab === "built"
    ? "Starter skills that ship with OPERATOR. A newer version is offered on the skill, never applied by itself."
    : "Shared by people on OPERATOR through Operator-A/packs. Each one passed OPERATOR’s checks and a maintainer’s read before it shows here.";
  return (
    <div className="dp sk">
      <Link href="/skills" className="sk-back">‹ Skills</Link>
      <header className="sk-head">
        <span className="sk-hl"><h1>Browse more</h1><span>Adding puts a skill in your library, on for no one. You pick the agents.</span></span>
        {owner && act && !v.missing && <button type="button" className="sk-btn" onClick={() => setImporting(true)}>Import a SKILL.md</button>}
      </header>
      {v.missing ? <section className="sk-card sk-empty">Skills aren’t set up yet: the database needs its skills tables.</section> : (
        <>
          {importing && owner && act && (
            <section className="sk-card sk-imp" aria-label="Import a SKILL.md">
              <div className="sk-imp-l">
                <b>Import a SKILL.md</b>
                <span className="sk-mut">From Claude or another agent tool. OPERATOR keeps the words only: its name becomes the title, its description the when-to-use line, and the body the steps. Scripts, attached files and links are left out.</span>
                <label className="sk-drop">
                  <input type="file" accept=".md,text/markdown,text/plain" onChange={(e) => pickFile(e.target.files?.[0])} />
                  {imp ? <><b>{imp.name}</b><span>{imp.size} · read</span></> : <><b>Choose a SKILL.md</b><span>One file, up to 40 KB</span></>}
                </label>
              </div>
              <div className="sk-imp-r">
                <span className="sk-imp-h">It will look like this</span>
                {!imp ? <span className="sk-mut">Pick a file to see it here first.</span> : "problem" in imp.read ? <span className="sk-imp-left bad">{imp.read.problem}</span> : (
                  <>
                    <b className="sk-imp-t">{imp.read.ok.title}</b>
                    <span className="sk-imp-w">{imp.read.ok.when}</span>
                    {leftWords(imp.read.ok.left) && <span className="sk-imp-left">{leftWords(imp.read.ok.left)}</span>}
                  </>
                )}
                <span className="sk-imp-act">
                  <button type="button" className="sk-btn" disabled={busy} onClick={() => { setImporting(false); setImp(null); }}>Cancel</button>
                  <button type="button" className="sk-btn dark" disabled={busy || !imp || "problem" in imp.read} onClick={() => imp && go(() => act.imp(imp.text))}>Add to library</button>
                </span>
              </div>
            </section>
          )}
          <div className="sk-tabs" role="tablist" aria-label="Where from">
            {TABS.map(([id, label]) => <button key={id} type="button" role="tab" aria-selected={tab === id} className={tab === id ? "on" : ""} onClick={() => setTab(id)}>{label}</button>)}
          </div>
          <span className="sk-tabline">{line}</span>
          {cards.length === 0 ? (
            <section className="sk-card sk-empty">{tab === "built" ? "No built-in skills." : v.commState === "off" ? "Community skills are turned off on this OPERATOR." : v.commState === "down" ? "Community skills couldn’t be read just now. Try again in a few minutes." : "No community skills yet. Share one: open a skill, choose Export, and send the file to Operator-A/packs as a pull request."}</section>
          ) : (
            <div className="sk-grid">
              {cards.map((c) => (
                <div key={c.id} className="sk-tile sk-bcard">
                  <span className="sk-tile-top"><span className={`sk-src ${tab === "built" ? "builtin" : "community"}`}>{tab === "built" ? "Built-in" : "Community"}</span><span className="sk-v">v{c.v} · {c.by}</span></span>
                  <b className="sk-tile-t">{c.title}</b>
                  <span className="sk-tile-w">{c.when}</span>
                  {open === c.id && <span className="sk-bsteps">{c.steps}</span>}
                  <span className="sk-tile-foot">
                    <span className="sk-uses">{c.line}</span>
                    <button type="button" className="sk-link" onClick={() => setOpen(open === c.id ? null : c.id)}>{open === c.id ? "Hide steps" : "Steps"}</button>
                    <span className="sk-sp" />
                    {c.have ? <span className="sk-have">In your library</span>
                      : owner && act ? <button type="button" className="sk-btn dark sm" disabled={busy || !v.room} title={v.room ? undefined : "Your library is full."} onClick={() => go(() => act.add(tab === "built" ? "builtin" : "community", c.id))}>Add to library</button> : null}
                  </span>
                </div>
              ))}
            </div>
          )}
        </>
      )}
      {toastEl}
    </div>
  );
}

// ---- One skill: its page, and the same editor for a new one

function UsesPicker({ uses, choices, onChange }: { uses: string[]; choices: ToolChoice[]; onChange: (u: string[]) => void }) {
  const [adding, setAdding] = useState("");
  const label = (id: string) => choices.find((c) => c.id === id)?.label ?? id;
  return (
    <span className="sk-uses-edit">
      {uses.map((u) => <span key={u} className="sk-tool">{label(u)}<button type="button" aria-label={`Take out ${label(u)}`} onClick={() => onChange(uses.filter((x) => x !== u))}>×</button></span>)}
      {uses.length < SKILL_CAPS.uses && (
        <span className="sk-tool-add">
          <Select size="sm" label="Add a tool the steps expect" title="Add a tool" placeholder="+ Add a tool" value={adding} onChange={(id) => { setAdding(""); if (id && !uses.includes(id)) onChange([...uses, id]); }} options={choices.filter((c) => !uses.includes(c.id)).map((c) => ({ value: c.id, label: c.label, icon: "plug" }))} />
        </span>
      )}
    </span>
  );
}

function Editor({ w, setW, choices, nextV }: { w: Words; setW: (w: Words) => void; choices: ToolChoice[]; nextV: number | null }) {
  return (
    <div className="sk-edit">
      <label>Title<input value={w.title} maxLength={SKILL_CAPS.title} placeholder="Like “Write a subject line”" onChange={(e) => setW({ ...w, title: e.target.value })} /></label>
      <label>When to use it<input value={w.when} maxLength={SKILL_CAPS.when} placeholder="One line: the task it fits" onChange={(e) => setW({ ...w, when: e.target.value })} /></label>
      <label>{nextV ? "Edit the steps" : "Steps"}<textarea rows={9} value={w.steps} maxLength={SKILL_CAPS.steps} placeholder={"1. …\n2. …"} onChange={(e) => setW({ ...w, steps: e.target.value })} /></label>
      <span className="sk-field">Uses <span className="sk-mut">tools the steps expect, at most {SKILL_CAPS.uses}. A skill never gives an agent a tool</span></span>
      <UsesPicker uses={w.uses} choices={choices} onChange={(uses) => setW({ ...w, uses })} />
    </div>
  );
}

export function NewSkill({ choices, owner, create }: { choices: ToolChoice[]; owner: boolean; create: ((w: Words) => Promise<Result>) | null }) {
  const { busy, go, toastEl } = useTaps();
  const [w, setW] = useState<Words>({ title: "", when: "", steps: "", uses: [] });
  const chars = w.steps.trim().length;
  return (
    <div className="dp sk">
      <Link href="/skills" className="sk-back">‹ Skills</Link>
      <header className="sk-head top">
        <span className="sk-hl"><span className="sk-meta"><span className="sk-src own">Yours</span><span>New skill</span></span><h1>{w.title.trim() || "New skill"}</h1></span>
        {owner && create && <button type="button" className="sk-btn dark" disabled={busy || !w.title.trim() || !w.when.trim() || !w.steps.trim()} onClick={() => go(() => create(w))}>Save</button>}
      </header>
      <section className="sk-card" aria-label="Steps">
        <span className="sk-ch"><b>Steps</b><span>{chars.toLocaleString("en-US")} of {SKILL_CAPS.steps.toLocaleString("en-US")} characters · an agent opens these when the task fits</span></span>
        {owner && create ? <Editor w={w} setW={setW} choices={choices} nextV={null} /> : <span className="sk-mut">Only the owner adds skills.</span>}
        <span className="sk-mut">Saving makes v1, on for no one. Then switch it on for the agents that should use it.</span>
      </section>
      {toastEl}
    </div>
  );
}

/** Export: the skill as a skill file, downloaded in the browser; nothing is sent anywhere. */
function download(name: string, body: string) {
  const url = URL.createObjectURL(new Blob([body], { type: "application/json" }));
  const a = document.createElement("a");
  a.href = url; a.download = name; a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function SkillPage({ v, owner, act }: { v: SkillView; owner: boolean; act: { save: (w: Words) => Promise<Result>; back: (n: number) => Promise<Result>; on: (agentId: string, skillId: string, on: boolean) => Promise<Result>; take: () => Promise<Result> } | null }) {
  const { busy, go, toastEl } = useTaps();
  const start = (): Words => ({ title: v.title, when: v.when, steps: v.steps, uses: v.uses.map((u) => u.id) });
  const [edit, setEdit] = useState(false);
  const [w, setW] = useState<Words>(start);
  const [drawn, setDrawn] = useState(v);
  if (drawn !== v) { setDrawn(v); setW(start()); }
  const withIt = v.agents.filter((a) => a.on).map((a) => a.name);
  const onNames = withIt.length ? (withIt.length <= 2 ? withIt.join(" and ") : `${withIt.length} agents`) : "Agents you switch it on for";
  return (
    <div className="dp sk">
      <Link href="/skills" className="sk-back">‹ Skills</Link>
      <header className="sk-head top">
        <span className="sk-hl">
          <span className="sk-meta"><span className={`sk-src ${v.src}`}>{v.srcWord}</span><span>v{v.v} · changed {v.changed}</span></span>
          <h1>{v.title}</h1>
          <span className="sk-when"><b>When to use it:</b> {v.when}</span>
        </span>
        {owner && act && (edit
          ? <span className="sk-two"><button type="button" className="sk-btn" disabled={busy} onClick={() => { setEdit(false); setW(start()); }}>Cancel</button><button type="button" className="sk-btn dark" disabled={busy} onClick={() => go(() => act.save(w), (r) => { if (r.ok) setEdit(false); })}>Save as v{v.nextV}</button></span>
          : <span className="sk-two"><button type="button" className="sk-btn" title="A .json file to share by pull request to Operator-A/packs" onClick={() => download(v.file.name, v.file.body)}>Export</button><button type="button" className="sk-btn dark" onClick={() => setEdit(true)}>Edit</button></span>)}
        {!(owner && act) && <button type="button" className="sk-btn" onClick={() => download(v.file.name, v.file.body)}>Export</button>}
      </header>

      {v.update && !edit && (
        <section className="sk-card sk-upd" aria-label={`Version ${v.update.v} is out`}>
          <span className="sk-ch"><b>v{v.update.v} is out</b><span>From {v.update.author === "OPERATOR" ? "Built-in" : v.update.author} · nothing changes until you take it</span></span>
          {v.update.diff.length > 0 && <span className="sk-diff">{v.update.diff.map((l, i) => <span key={i} className={l.kind}>{l.text}</span>)}</span>}
          {v.update.other.map((o) => <span key={o} className="sk-mut">{o}</span>)}
          {owner && act && <span className="sk-sug-act"><button type="button" className="sk-btn dark" disabled={busy} onClick={() => go(() => act.take())}>Take v{v.update.v}</button></span>}
        </section>
      )}

      <div className="sk-cols">
        <div className="sk-col">
          <section className="sk-card" aria-label="Steps">
            <span className="sk-ch"><b>Steps</b><span>{(edit ? w.steps.trim() : v.steps).length.toLocaleString("en-US")} of {SKILL_CAPS.steps.toLocaleString("en-US")} characters · an agent opens these when the task fits</span></span>
            {edit ? (
              <>
                <Editor w={w} setW={setW} choices={v.choices} nextV={v.nextV} />
                <span className="sk-mut">Saving makes v{v.nextV}. {onNames} use{withIt.length === 1 ? "s" : ""} it from {withIt.length === 1 ? "its" : "their"} next run. Go back is one tap.</span>
              </>
            ) : v.shown.ordered
              ? <ol className="sk-steps">{v.shown.lines.map((l, i) => <li key={i}>{l}</li>)}</ol>
              : <div className="sk-steps plain">{v.shown.lines.map((l, i) => <p key={i}>{l}</p>)}</div>}
          </section>

          {!edit && (
            <section className="sk-card" aria-label="Uses">
              <span className="sk-ch"><b>Uses</b><span>Tools the steps expect. A skill never gives an agent a tool</span></span>
              {v.uses.length ? <span className="sk-tools">{v.uses.map((u) => <span key={u.id} className="sk-tool">{u.label}</span>)}</span> : <span className="sk-mut">No tools named.</span>}
              {v.gaps.map((g) => (
                <span key={g.agentId} className="sk-gap"><span>{g.agent} can’t use {g.tools.join(", ")}, so it will skip what needs {g.tools.length === 1 ? "it" : "them"}.</span><Link href="/connections">Give it on Connections ›</Link></span>
              ))}
            </section>
          )}
        </div>

        <div className="sk-col">
          <section className="sk-card" aria-label="Agents with it">
            <span className="sk-ch"><b>Agents with it</b><span>{v.onCount} on · {SKILL_CAPS.perAgent} skills per agent at most</span></span>
            {v.agents.length === 0 && <span className="sk-mut">No agents yet.</span>}
            {v.agents.map((a) => (
              <div key={a.id} className="sk-agent">
                <span className={`pj-av l t${a.tint}`}>{a.init}</span>
                <span className="sk-agent-n"><Link href={agentHref(a.id)}>{a.name}</Link>{a.line && <span>{a.line}</span>}</span>
                <Switch on={a.on} label={`${a.name} uses this skill`} busy={busy} onFlip={owner && act ? () => go(() => act.on(a.id, v.id, !a.on)) : null} />
              </div>
            ))}
          </section>

          <section className="sk-card sk-going" aria-label="How it’s going">
            <b>How it’s going</b>
            <span className="sk-stat"><b>{v.opened}</b><span>times opened, last 30 days</span></span>
            <span className="sk-stat"><b className={v.good.tone}>{v.good.words}</b><span>{v.good.tone === "none" ? "rated runs that used it were Good (needs 3 rated)" : "rated runs that used it were Good"}</span></span>
          </section>

          <section className="sk-card" aria-label="Versions">
            <b className="sk-vh">Versions</b>
            {v.versions.map((x) => (
              <div key={x.n} className="sk-ver">
                <span className={`sk-vchip${x.live ? " live" : ""}`}>v{x.n}</span>
                <span className="sk-ver-t"><span>{x.what}</span><span>{x.who}</span></span>
                {x.live ? <span className="sk-inuse">In use</span> : owner && act ? <button type="button" className="sk-btn sm" disabled={busy} onClick={() => go(() => act.back(x.n))}>Go back to v{x.n}</button> : null}
              </div>
            ))}
          </section>
        </div>
      </div>
      {toastEl}
    </div>
  );
}

// ---- An agent's Skills tab (between Desk and Scoreboard)

export function AgentSkills({ v, name, owner, on, keep, discard, busy, run }: { v: AgentSkillsView | null; name: string; owner: boolean; on: ((skillId: string, on: boolean) => Promise<Result>) | null; keep: ((id: string) => Promise<Result>) | null; discard: ((id: string) => Promise<Result>) | null; busy: boolean; run: (fn: () => Promise<Result>) => void }) {
  const [q, setQ] = useState("");
  if (!v || v.missing) return <div role="tabpanel" id="panel-skills" aria-labelledby="tab-skills"><section className="sk-card sk-empty">Skills aren’t set up yet: the database needs its skills tables.</section></div>;
  const lib = v.lib.filter((l) => match(q, l.title, l.meta));
  const full = v.onCount >= v.cap;
  return (
    <div className="sk-tab" role="tabpanel" id="panel-skills" aria-labelledby="tab-skills">
      <div className="sk-col">
        {v.waiting.map((s) => <section key={s.id} className="sk-card sk-sug-one" aria-label={`Suggested by ${name}`}><Suggestion s={s} busy={busy} keep={owner ? keep : null} discard={owner ? discard : null} run={run} /></section>)}
        <section className="sk-card" aria-label={`${name}’s skills`}>
          <span className="sk-ch"><b>{name}’s skills</b><span>{v.onCount} of {v.cap} on · {name} opens one when the task fits</span></span>
          {v.mine.length === 0 && <span className="sk-mut">None yet. {owner ? "Add one from your library." : "The owner adds them."}</span>}
          {v.mine.map((m) => (
            <div key={m.id} className="sk-mine">
              <div className="sk-mine-r">
                <span className="sk-mine-t"><Link href={`/skills/${m.id}`}>{m.title}</Link><span>{m.when}</span></span>
                <span className="sk-uses">{m.uses}</span>
                <Switch on={m.on} label={`${name} uses ${m.title}`} busy={busy} onFlip={on && (m.on || !full) ? () => run(() => on(m.id, !m.on)) : null} />
              </div>
              {m.gap && <span className="sk-gap"><span>Uses {m.gap}, which {name} can’t use. It will skip what needs {m.gap.includes(",") ? "them" : "it"}.</span><Link href="?change=can">Give it on Can do ›</Link></span>}
            </div>
          ))}
        </section>
        <span className="sk-foot">A skill says how to do a task. What {name} may do, and whether it asks you first, stays on Can do.</span>
      </div>

      {owner && on && (
        <section className="sk-add" aria-label="Add a skill">
          <span className="sk-ch"><b>Add a skill</b><span>From your library</span></span>
          <label className="sk-search"><span className="sk-sr">Search your skills</span><input type="search" placeholder="Search your skills" value={q} onChange={(e) => setQ(e.target.value)} /></label>
          {v.lib.length === 0 ? <span className="sk-mut">Every skill in your library is here already. <Link href="/skills/new">Write a new one ›</Link></span>
            : lib.length === 0 ? <span className="sk-mut">No skills match.</span>
            : lib.map((l) => (
              <div key={l.id} className="sk-libr">
                <span className="sk-libr-t"><b>{l.title}</b><span>{l.meta}</span></span>
                <button type="button" className="sk-btn sm" disabled={busy || full} title={full ? `${name} has ${v.cap} skills on. Switch one off first.` : undefined} onClick={() => run(() => on(l.id, true))}>Add</button>
              </div>
            ))}
          <Link href="/skills" className="sk-more">See your whole library ›</Link>
        </section>
      )}
    </div>
  );
}

