"use client";
// A department's settings page (docs/department-pages.md, "Pages instead of drawers" slice 4), as in the approved
// mockup: a section list on the left (General, Limits, Drafts, Rules, Share or remove) and each setting as a row with a
// sentence on what it does and what it does now. Each row saves on its own with a Saved tick; there is no single Save.
// Raising a limit asks to confirm in its row first. Every change goes through the same owner-only server actions the
// drawer used, which check the role again; anyone else reads the settings without controls.
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState, useTransition } from "react";
import { deptViewHref } from "@/dashboard/company-rules";
import { SETTINGS_SECTIONS, budgetLine, budgetShare, emailsLine, removeLine } from "@/dashboard/dept-settings-rules";

type Result = { ok: boolean; text: string };
export interface DeptSettingsData {
  id: string; name: string; head: string | null; agents: string[];
  /** Monthly AI budget (null: none) and what its agents spent this month, added up in code. */
  budget: number | null; spent: number; ceiling: number; month: string;
  /** Its email cap (null: the company cap) and the company cap it sits under. */
  emails: number | null; companyEmails: number;
  leadChecks: boolean; reviewHours: number;
  rules: { id: string; text: string }[];
  /** Only a department where every seat is open can be removed. */
  removable: boolean;
  /** A newer version of the pack it came from (packs slice 3b), with what it would change, worked out in code. */
  offer: { to: number; name: string; lines: { mark: "+" | "~" | "="; text: string }[]; warns: string[]; drafts: number } | null;
  /** Export as a pack: its page, for the owner. */
  exportHref: string | null;
}
export interface DeptSettingsActions {
  rename: (name: string) => Promise<Result>;
  budget: (v: string, confirmed: boolean) => Promise<Result>;
  emails: (v: string, confirmed: boolean) => Promise<Result>;
  leadChecks: (on: boolean) => Promise<Result>;
  addRule: (text: string) => Promise<Result>;
  forgetRule: (ruleId: string) => Promise<Result>;
  remove: () => Promise<Result>;
  savePack: () => Promise<Result>;
}
type Crumb = { label: string; href: string };
type Row = "name" | "budget" | "emails" | "lead" | "rule" | "remove" | "pack";

const BACK = <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M15 18l-6-6 6-6" /></svg>;
const asksConfirm = (r: Result) => !r.ok && /^Confirm first/.test(r.text);
const numText = (n: number | null) => (n == null ? "" : String(n));

export function DeptSettingsPage({ d, act, owner, back }: { d: DeptSettingsData; act: DeptSettingsActions; owner: boolean; back: Crumb }) {
  const router = useRouter();
  const [busy, start] = useTransition();
  const init = () => ({ name: d.name, budget: numText(d.budget), emails: numText(d.emails) });
  const [f, setF] = useState(init);
  const [drawn, setDrawn] = useState(d);
  // a fresh server draw after a save holds the saved values
  if (drawn !== d) { setDrawn(d); setF(init()); }
  const [rule, setRule] = useState("");
  const [saved, setSaved] = useState<Row | null>(null);
  const [said, setSaid] = useState<{ row: Row; text: string; bad: boolean } | null>(null);
  const [confirm, setConfirm] = useState<{ row: "budget" | "emails"; text: string } | null>(null);
  const [sure, setSure] = useState(false);
  const [later, setLater] = useState(false);
  const [here, setHere] = useState<string>(SETTINGS_SECTIONS[0].id);

  // the section list marks the section on screen
  useEffect(() => {
    const seen = new IntersectionObserver((es) => { const e = es.find((x) => x.isIntersecting); if (e) setHere(e.target.id); }, { rootMargin: "0px 0px -70% 0px" });
    for (const s of SETTINGS_SECTIONS) { const el = document.getElementById(s.id); if (el) seen.observe(el); }
    return () => seen.disconnect();
  }, []);

  // one row through its own action; a raised limit stops for a confirm in that row
  const go = (row: Row, fn: () => Promise<Result>, after?: () => void) => start(async () => {
    try {
      const r = await fn();
      if (asksConfirm(r) && (row === "budget" || row === "emails")) { setConfirm({ row, text: `Raise ${r.text.replace(/^Confirm first:?\s*/, "").replace(/\.$/, "")}?` }); setSaid(null); return; }
      setConfirm(null);
      if (!r.ok) { setSaid({ row, text: r.text, bad: true }); return; }
      setSaid(row === "rule" || row === "pack" ? { row, text: r.text, bad: false } : null);
      setSaved(row);
      setTimeout(() => setSaved((x) => (x === row ? null : x)), 2600);
      after?.();
    } catch (e) { setSaid({ row, text: e instanceof Error ? e.message : "Something went wrong.", bad: true }); }
  });
  const saveName = () => { const v = f.name.trim(); if (v && v !== d.name) go("name", () => act.rename(v)); else setF((x) => ({ ...x, name: d.name })); };
  const saveNum = (row: "budget" | "emails", confirmed = false) => {
    const v = f[row].trim();
    if (!confirmed && v === numText(row === "budget" ? d.budget : d.emails)) return;
    go(row, () => (row === "budget" ? act.budget(v, confirmed) : act.emails(v, confirmed)));
  };
  const enter = (fn: () => void) => (e: React.KeyboardEvent<HTMLInputElement>) => { if (e.key === "Enter") { e.preventDefault(); fn(); } };
  const tick = (row: Row) => (saved === row ? <span className="dsp-ok" role="status">Saved</span> : null);
  const note = (row: Row) => (said?.row === row ? <span className={`dsp-said${said.bad ? " bad" : ""}`} role="status">{said.text}</span> : null);
  const ask = (row: "budget" | "emails") => confirm?.row === row && (
    <div className="dsp-confirm" role="alert">
      <span>{confirm.text}</span>
      <button type="button" className="dp-btn dark" disabled={busy} onClick={() => saveNum(row, true)}>Confirm</button>
      <button type="button" className="dp-btn" disabled={busy} onClick={() => { setConfirm(null); setF(init()); }}>Keep it</button>
    </div>
  );
  const share = budgetShare(d.spent, d.budget);
  const lead = d.head ?? "The head";

  return (
    <div className="apg dsp dp-tok">
      <div className="apg-top">
        <Link href={back.href} className="apg-back" aria-label={`Back to ${back.label}`}>{BACK}</Link>
        <span className="apg-top-t">{d.name} settings</span>
        <nav aria-label="Breadcrumb" className="apg-crumb"><span><Link href={back.href}>{back.label}</Link><span aria-hidden="true">/</span></span><span className="me">Settings</span></nav>
      </div>
      <div className="dsp-title"><h1>{d.name} settings</h1><span>{d.head ? `Led by ${d.head}` : "No head yet"} · {d.agents.length} agent{d.agents.length === 1 ? "" : "s"}{owner ? "" : " · Only the owner changes these"}</span></div>

      <div className="dsp-grid">
        <nav aria-label="Sections" className="dsp-nav">
          {SETTINGS_SECTIONS.map((s) => <a key={s.id} href={`#${s.id}`} className={here === s.id ? "on" : undefined} aria-current={here === s.id ? "location" : undefined}>{s.label}</a>)}
        </nav>
        <div className="dsp-secs">
          {d.offer && !later && owner && (
            <section className="pk-update" aria-label={`A newer ${d.offer.name} pack`}>
              <div className="pk-update-h"><span className="pk-tag acc">Version {d.offer.to}</span><b>A newer {d.offer.name} pack</b></div>
              <div className="pk-diff">{d.offer.lines.map((l, i) => <div key={i} className={l.mark === "+" ? "p" : l.mark === "~" ? "c" : "k"}><i>{l.mark}</i><span>{l.text}</span></div>)}</div>
              {d.offer.warns.map((w) => <div key={w} className="pk-box warn">{w}</div>)}
              <div className="dp-btns"><button type="button" className="dp-btn dark" disabled={busy} onClick={() => go("pack", act.savePack, () => setLater(true))}>Save as drafts</button><button type="button" className="dp-btn" disabled={busy} onClick={() => setLater(true)}>Not now</button></div>
              <span className="dp-note">{d.offer.drafts ? "Each draft needs a clean try and your Go live, like any change to an agent." : "No agent changes: saving moves the department to this version."}</span>
              {note("pack")}
            </section>
          )}

          <section id="general" aria-labelledby="dsp-g" className="dsp-sec">
            <h2 id="dsp-g">General</h2>
            <div className="dsp-row">
              <div className="dsp-w"><label htmlFor="dsp-name">Name</label><p>Shown in the menu and on every card from {d.name}.</p>{note("name")}</div>
              <div className="dsp-in"><input id="dsp-name" type="text" maxLength={60} value={f.name} disabled={!owner || busy} onChange={(e) => setF({ ...f, name: e.target.value })} onBlur={saveName} onKeyDown={enter(saveName)} />{tick("name")}</div>
            </div>
          </section>

          <section id="limits" aria-labelledby="dsp-l" className="dsp-sec">
            <h2 id="dsp-l">Limits</h2>
            <div className="dsp-row">
              <div className="dsp-w"><label htmlFor="dsp-budget">AI budget a month</label><p>{budgetLine(d.spent, d.budget, d.month)} Shared by every agent in {d.name}. Blank for none, up to ${d.ceiling}.</p>
                {share != null && <div className="ds-meter" aria-hidden="true"><i style={{ width: `${share}%` }} /></div>}{note("budget")}</div>
              <div className="dsp-in"><span className="dsp-pre" aria-hidden="true">$</span><input id="dsp-budget" type="number" inputMode="decimal" min={0} max={d.ceiling} step={5} placeholder="None" value={f.budget} disabled={!owner || busy} onChange={(e) => { setF({ ...f, budget: e.target.value }); setConfirm(null); }} onBlur={() => saveNum("budget")} onKeyDown={enter(() => saveNum("budget"))} />{tick("budget")}</div>
              {ask("budget")}
            </div>
            <div className="dsp-row">
              <div className="dsp-w"><label htmlFor="dsp-emails">Emails a day</label><p>{emailsLine(d.name, d.emails, d.companyEmails)}</p>{note("emails")}</div>
              <div className="dsp-in"><input id="dsp-emails" type="number" inputMode="numeric" min={0} max={d.companyEmails} step={1} placeholder={String(d.companyEmails)} value={f.emails} disabled={!owner || busy} onChange={(e) => { setF({ ...f, emails: e.target.value }); setConfirm(null); }} onBlur={() => saveNum("emails")} onKeyDown={enter(() => saveNum("emails"))} />{tick("emails")}</div>
              {ask("emails")}
            </div>
          </section>

          <section id="drafts" aria-labelledby="dsp-d" className="dsp-sec">
            <h2 id="dsp-d">Drafts</h2>
            <div className="dsp-row sw">
              <div className="dsp-w"><b>{lead} checks drafts first</b><p>A draft from an agent in {d.name} waits up to {d.reviewHours} hours for {d.head ?? "the agent above it"}, who adds a note or sends it back once, before it reaches your Approvals.</p>{note("lead")}</div>
              <div className="dsp-in end">{tick("lead")}<button type="button" role="switch" aria-checked={d.leadChecks} aria-label={`${lead} checks drafts first`} className="dsp-sw" disabled={!owner || busy} onClick={() => go("lead", () => act.leadChecks(!d.leadChecks))}><i /></button></div>
            </div>
          </section>

          <section id="rules" aria-labelledby="dsp-r" className="dsp-sec">
            <h2 id="dsp-r">Rules every agent in {d.name} follows</h2>
            <ul className="dsp-rules">
              {d.rules.length === 0 && <li className="none">No rules yet. A rule adds a do or don’t to every agent here, from its next run.</li>}
              {d.rules.map((r) => <li key={r.id}><span>{r.text}</span>{owner && <button type="button" disabled={busy} onClick={() => go("rule", () => act.forgetRule(r.id))} aria-label={`Remove the rule: ${r.text}`}>Remove</button>}</li>)}
              {owner && (
                <li className="add">
                  <label htmlFor="dsp-rule" className="sr-only">New rule</label>
                  <input id="dsp-rule" type="text" maxLength={280} placeholder="Add a rule, like: Never promise a payment date." value={rule} disabled={busy} onChange={(e) => setRule(e.target.value)} onKeyDown={enter(() => { if (rule.trim()) go("rule", () => act.addRule(rule), () => setRule("")); })} />
                  <button type="button" className="dp-btn dark" disabled={busy || !rule.trim()} onClick={() => go("rule", () => act.addRule(rule), () => setRule(""))}>Add</button>
                </li>
              )}
            </ul>
            <p className="dsp-foot">A rule never raises a cap or gives access. You can also ask {d.head ?? "the head"} to add one.{note("rule")}</p>
          </section>

          <section id="share" aria-labelledby="dsp-s" className="dsp-sec">
            <h2 id="dsp-s">Share or remove</h2>
            {d.exportHref && (
              <div className="dsp-row">
                <div className="dsp-w"><b>Export as a pack</b><p>A file with {d.name}’s seats, agents and chains, without your data. {d.name} doesn’t change.</p></div>
                <div className="dsp-in end"><Link href={d.exportHref} className="dp-btn">Export</Link></div>
              </div>
            )}
            <div className="dsp-row">
              <div className="dsp-w"><b className="dsp-red">Remove {d.name}</b><p>{removeLine(d.removable, d.agents)}</p>{note("remove")}</div>
              <div className="dsp-in end">
                {sure && d.removable && owner
                  ? <><button type="button" className="dp-btn dsp-danger" disabled={busy} onClick={() => go("remove", act.remove, () => router.push(deptViewHref("cards")))}>Remove for good</button><button type="button" className="dp-btn" disabled={busy} onClick={() => setSure(false)}>Keep it</button></>
                  : <button type="button" className="dp-btn dsp-danger" disabled={busy || !d.removable || !owner} onClick={() => setSure(true)}>Remove</button>}
              </div>
            </div>
          </section>
        </div>
      </div>
    </div>
  );
}
