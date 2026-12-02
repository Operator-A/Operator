"use client";
// Export as a pack, on its own page (docs/department-pages.md, "Pages instead of drawers" slice 4): the choices on the
// left (the pack's name, what it does, its author, and what each word that names the business becomes), and on the
// right a readable preview of what the file holds (seats, agents, chains, goals) and what it leaves out. Every check
// runs on the server, in code (core/pack-export-rules.ts), through the owner-only exportPack action; this side only
// holds what the owner typed and hands back the file. Nothing in the business changes.
import Link from "next/link";
import { useState, useTransition } from "react";
import { CATALOG_REPO } from "@/core/pack-market-view";
import type { PackPreview } from "@/core/pack-export-rules";
import { Lines, download } from "./packFiles";

type Exported = { ok: true; file: string; name: string; size: string; version: number; id: string; text: string } | { ok: false; problems: string[]; text: string };
export interface ExportStartView { title: string; name: string; about: string; author: string; words: { word: string; places: string }[]; left: string[]; kept: string; preview: PackPreview }
type Crumb = { label: string; href: string };

const BACK = <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M15 18l-6-6 6-6" /></svg>;

export function ExportPage({ start: s0, act, crumbs }: {
  start: ExportStartView;
  act: (head: { name: string; about: string; author: string }, replace: Record<string, string>, save: boolean) => Promise<Exported>;
  /** Where it was opened from, last one first back. */
  crumbs: Crumb[];
}) {
  const [name, setName] = useState(s0.name);
  const [about, setAbout] = useState(s0.about);
  const [author, setAuthor] = useState(s0.author);
  const [rep, setRep] = useState<Record<string, string>>({});
  const [done, setDone] = useState<Extract<Exported, { ok: true }> | null>(null);
  const [problems, setProblems] = useState<string[]>([]);
  const [saved, setSaved] = useState<string | null>(null);
  const [busy, start] = useTransition();
  const missing = s0.words.filter((w) => !(rep[w.word] ?? "").trim()).length;
  const run = (save: boolean) => start(async () => {
    const r = await act({ name, about, author }, rep, save).catch((e: unknown) => ({ ok: false as const, problems: [e instanceof Error ? e.message : "Something went wrong."], text: "" }));
    if (r.ok) { setDone(r); setProblems([]); if (save) setSaved(r.text); } else { setProblems(r.problems); if (save) setSaved(null); }
  });
  const back = crumbs[crumbs.length - 1];
  const p = s0.preview;
  const shown = (author.trim() && author.trim() !== "An OPERATOR user") ? `“${author.trim()}”` : "“An OPERATOR user”";

  return (
    <div className="apg xpg dp-tok">
      <div className="apg-top">
        <Link href={back.href} className="apg-back" aria-label={`Back to ${back.label}`}>{BACK}</Link>
        <span className="apg-top-t">Export</span>
        <nav aria-label="Breadcrumb" className="apg-crumb">
          {crumbs.map((c) => <span key={c.href}><Link href={c.href}>{c.label}</Link><span aria-hidden="true">/</span></span>)}
          <span className="me">Export</span>
        </nav>
      </div>
      <div className="dsp-title"><h1>{s0.title}</h1><span>A file to share or upload somewhere else. Nothing in your business changes.</span></div>

      <div className="xpg-cols">
        <section className="dsp-sec xpg-choose" aria-labelledby="xpg-c">
          <h2 id="xpg-c">{done ? "Your file is ready" : "Choices"}</h2>
          {done ? (
            <div className="xpg-body">
              <Lines good lines={["No words that name your business or people", "Passes the same checks as a built-in pack", `${done.name}, ${done.size}, version ${done.version}`]} />
              {problems.length > 0 && <Lines lines={problems} />}
              <div className="xpg-acts">
                <button type="button" className="dp-btn dark" onClick={() => download(done.name, done.file)}>Download .json</button>
                <button type="button" className="dp-btn" disabled={busy || !!saved} onClick={() => run(true)}>{saved ? "Saved" : busy ? "Saving…" : "Save to your packs"}</button>
                <button type="button" className="dp-btn" disabled={busy} onClick={() => { setDone(null); setSaved(null); }}>Change choices</button>
              </div>
              {saved && <span className="dsp-said" role="status">{saved}</span>}
              <span className="pk-h6">Share it with everyone on OPERATOR</span>
              <div className="pf-steps">
                <div><b className="n">1</b><span><b>Download .json</b> above.</span></div>
                <div><b className="n">2</b><span>On GitHub, open <a href={CATALOG_REPO} target="_blank" rel="noopener noreferrer"><b>Operator-A/packs</b></a> and choose <b>Add file → Upload files</b>. Put it in <b>packs/</b> and start a pull request.</span></div>
                <div><b className="n">3</b><span>Its checks run the same code as this page. A maintainer reads every instruction, then merges it or says what to change.</span></div>
              </div>
              <div className="pk-box">Once it’s merged it shows under Community for every business on OPERATOR, with {shown} as the author. Nothing from your business goes with it beyond what’s in the file.</div>
            </div>
          ) : (
            <div className="xpg-body">
              <div className="fld"><label htmlFor="xpg-name">Pack name</label><input type="text" id="xpg-name" value={name} maxLength={60} onChange={(e) => setName(e.target.value)} /></div>
              <div className="fld"><label htmlFor="xpg-about">What it does</label><textarea id="xpg-about" rows={3} value={about} maxLength={200} onChange={(e) => setAbout(e.target.value)} /></div>
              <div className="fld"><label htmlFor="xpg-author">Author, shown with the pack</label><input type="text" id="xpg-author" value={author} maxLength={60} onChange={(e) => setAuthor(e.target.value)} /></div>
              {s0.words.length > 0 && <>
                <span className="pk-h6">Words that name your business or people</span>
                <div className="pk-box warn">These are in your agents’ instructions. Pick what each becomes in the file. Your agents keep their own words.</div>
                {s0.words.map((w) => (
                  <div key={w.word} className="pf-rep">
                    <span className="w">{w.word}</span><span className="arr" aria-hidden="true">→</span>
                    <input type="text" placeholder="Pick a word" aria-label={`What ${w.word} becomes`} maxLength={60} value={rep[w.word] ?? ""} onChange={(e) => setRep({ ...rep, [w.word]: e.target.value })} />
                    <small>{w.places}</small>
                  </div>
                ))}
              </>}
              {problems.length > 0 && <Lines lines={problems} />}
              <div className="xpg-acts">
                <button type="button" className="dp-btn dark" disabled={busy || missing > 0 || !name.trim() || !about.trim()} onClick={() => run(false)}>{busy ? "Checking…" : "Export"}</button>
                <Link href={back.href} className="dp-btn">Cancel</Link>
                <span className="dp-note">{missing ? `${missing} word${missing === 1 ? "" : "s"} still name${missing === 1 ? "s" : ""} your business. Export is ready once each one has a replacement.` : "Nothing in your business changes."}</span>
              </div>
            </div>
          )}
        </section>

        <aside className="dsp-sec xpg-prev" aria-labelledby="xpg-p">
          <h2 id="xpg-p">What the file holds</h2>
          <div className="xpg-body">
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
            <div className="xpg-blk"><span className="pk-h6">Left out of the file</span>
              <div className="pf-strip">
                {s0.left.map((l) => <div key={l}><i aria-hidden="true">{/become/.test(l) ? "~" : "–"}</i><span>{l}</span></div>)}
                <div><i aria-hidden="true">–</i><span>Your data, sign-ins and keys, and every run</span></div>
              </div></div>
          </div>
        </aside>
      </div>
    </div>
  );
}
