"use client";
// A business's own packs (packs slice 6), to the approved mockup: the Upload a pack sheet on the Packs page, Download
// and Remove on an own pack's page, and the Export as a pack sheet on a department or agent. Every check runs on the
// server, in code (core/pack-upload-rules.ts, core/pack-export-rules.ts), through owner-only server actions
// (dashboard/packActions.ts); this side only holds what the owner typed and hands back the file.
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, useTransition } from "react";
import { CATALOG_REPO, packHref } from "@/core/pack-market-view";
import { Shell, useSheet } from "./packSheet";

type Check = { ok: true; id: string; name: string; holds: string[]; text: string } | { ok: false; problems: string[]; text: string };
type Exported = { ok: true; file: string; name: string; size: string; version: number; id: string; text: string } | { ok: false; problems: string[]; text: string };

const MAX = 200_000;
const kb = (n: number) => `${Math.max(1, Math.round(n / 1000))} KB`;

/** Hands the browser a file to save. */
function download(name: string, text: string) {
  const url = URL.createObjectURL(new Blob([text], { type: "application/json" }));
  const a = document.createElement("a");
  a.href = url; a.download = name; a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

const Lines = ({ good, lines }: { good?: boolean; lines: string[] }) => (
  <div className={`pf-lines${good ? " good" : ""}`}>{lines.map((l) => <div key={l}><i aria-hidden="true">{good ? "✓" : "✕"}</i><span>{l}</span></div>)}</div>
);

/** Upload a pack: a file or pasted JSON, checked as it comes in; Save keeps it in the business's packs. */
export function UploadSheet({ closeHref, upload }: { closeHref: string; upload: (text: string, save: boolean) => Promise<Check> }) {
  const { open, close, router } = useSheet(closeHref);
  const [text, setText] = useState("");
  const [file, setFile] = useState<{ name: string; size: number } | null>(null);
  const [check, setCheck] = useState<Check | null>(null);
  const [busy, start] = useTransition();
  const pick = useRef<HTMLInputElement>(null);
  const seq = useRef(0);

  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  // checked on the server a moment after the text stops changing; an older answer never replaces a newer one
  function changeText(next: string) {
    setText(next);
    if (timer.current) clearTimeout(timer.current);
    const n = ++seq.current;
    if (!next.trim()) { setCheck(null); return; }
    timer.current = setTimeout(() => { upload(next, false).then((r) => { if (n === seq.current) setCheck(r); }, () => undefined); }, 350);
  }
  useEffect(() => () => { if (timer.current) clearTimeout(timer.current); }, []);

  async function onFile(f: File | undefined) {
    if (!f) return;
    setFile({ name: f.name.slice(0, 80), size: f.size });
    if (f.size > MAX) { changeText(""); setCheck({ ok: false, problems: [`A pack is at most ${MAX / 1000} KB; this file is ${kb(f.size)}.`], text: "" }); return; }
    changeText(await f.text());
  }
  const save = () => start(async () => {
    const r = await upload(text, true).catch((e: unknown) => ({ ok: false as const, problems: [e instanceof Error ? e.message : "Something went wrong."], text: "" }));
    if (r.ok) router.push(packHref(r.id)); else setCheck(r);
  });

  return (
    <Shell open={open} close={close} title="Upload a pack" sub="A pack file someone gave you, or one you exported." foot={<>
      <span className="dp-note note">Saving it keeps it in your packs. Nothing is added to your business yet.</span>
      <button type="button" className="dp-btn" onClick={close}>Cancel</button>
      <button type="button" className="dp-btn dark" disabled={busy || !check?.ok} onClick={save}>{busy ? "Saving…" : "Save to your packs"}</button>
    </>}>
      <input ref={pick} type="file" accept=".json,application/json" hidden onChange={(e) => onFile(e.target.files?.[0])} />
      <div className="pf-drop" onDragOver={(e) => e.preventDefault()} onDrop={(e) => { e.preventDefault(); onFile(e.dataTransfer.files?.[0]); }}>
        {file ? <><b>{file.name}</b><span>{kb(file.size)}</span></> : <><b>Choose a .json file</b><span>or paste the pack below. At most 200 KB.</span></>}
        <button type="button" className="dp-btn" onClick={() => pick.current?.click()}>{file ? "Choose another" : "Choose file"}</button>
      </div>
      <textarea className="pf-code" aria-label="Pack JSON" spellCheck={false} placeholder={'{ "id": "my-pack", "kind": "department", "version": 1, … }'} value={text} onChange={(e) => { changeText(e.target.value); setFile(null); }} />
      {check?.ok && <>
        <span className="pk-h6">Checked</span>
        <Lines good lines={check.holds} />
        <div className="pk-box warn"><b>Nobody reviewed this pack.</b> It’s checked by the same code as built-in packs, but its instructions are the author’s words. You’ll read every one on its page before you add it.</div>
      </>}
      {check && !check.ok && <>
        <span className="pk-h6">Not saved. Fix these in the file and upload it again</span>
        <Lines lines={check.problems} />
      </>}
    </Shell>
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

/**
 * Export as a pack: the name, line and author, a replacement for each word that names the business, then the file,
 * with how to share it with everyone on OPERATOR (packs slice 7): a pull request the owner opens on the community repo.
 */
export function ExportSheet({ closeHref, start: s0, act }: {
  closeHref: string;
  start: { title: string; name: string; about: string; author: string; words: { word: string; places: string }[]; left: string[]; kept: string };
  act: (head: { name: string; about: string; author: string }, replace: Record<string, string>, save: boolean) => Promise<Exported>;
}) {
  const { open, close } = useSheet(closeHref);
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
  const left = <>
    <span className="pk-h6">Left out of the file</span>
    <div className="pf-strip">
      {s0.left.map((l) => <div key={l}><i aria-hidden="true">{/become/.test(l) ? "~" : "–"}</i><span>{l}</span></div>)}
      <div><i aria-hidden="true">=</i><span>{s0.kept}</span></div>
    </div>
  </>;

  if (done) return (
    <Shell open={open} close={close} title={s0.title} sub="A file to share or upload somewhere else. Nothing here changes." foot={<>
      {saved && <span className="dp-note note" role="status">{saved}</span>}
      <button type="button" className="dp-btn" disabled={busy} onClick={() => { setDone(null); setSaved(null); }}>Back</button>
      <button type="button" className="dp-btn" disabled={busy || !!saved} onClick={() => run(true)}>{saved ? "Saved" : busy ? "Saving…" : "Save to your packs"}</button>
      <a href={CATALOG_REPO} target="_blank" rel="noopener noreferrer" className="dp-btn">Open the packs repo ↗</a>
      <button type="button" className="dp-btn dark" onClick={() => download(done.name, done.file)}>Download .json</button>
    </>}>
      <Lines good lines={["No words that name your business or people", "Passes the same checks as a built-in pack", `${done.name}, ${done.size}, version ${done.version}`]} />
      {problems.length > 0 && <Lines lines={problems} />}
      <span className="pk-h6">Share it with everyone on OPERATOR</span>
      <div className="pf-steps">
        <div><b className="n">1</b><span><b>Download .json</b> below.</span></div>
        <div><b className="n">2</b><span>On GitHub, open <b>Operator-A/packs</b> and choose <b>Add file → Upload files</b>. Put it in <b>packs/</b> and start a pull request.</span></div>
        <div><b className="n">3</b><span>Its checks run the same code as this sheet. A maintainer reads every instruction, then merges it or says what to change.</span></div>
      </div>
      <div className="pk-box">Once it’s merged it shows under Community for every business on OPERATOR, with {author.trim() && author.trim() !== "An OPERATOR user" ? `“${author.trim()}”` : "“An OPERATOR user”"} as the author. Nothing from your business goes with it beyond what’s in the file.</div>
      {left}
    </Shell>
  );

  return (
    <Shell open={open} close={close} title={s0.title} sub="A file to share or upload somewhere else. Nothing here changes." foot={<>
      <span className="dp-note note">{missing ? `${missing} word${missing === 1 ? "" : "s"} still name${missing === 1 ? "s" : ""} your business. Export is ready once each one has a replacement.` : "Nothing in your business changes."}</span>
      <button type="button" className="dp-btn" onClick={close}>Cancel</button>
      <button type="button" className="dp-btn dark" disabled={busy || missing > 0 || !name.trim() || !about.trim()} onClick={() => run(false)}>{busy ? "Checking…" : "Export"}</button>
    </>}>
      <div className="fld"><label htmlFor="pf-name">Pack name</label><input type="text" id="pf-name" value={name} maxLength={60} onChange={(e) => setName(e.target.value)} /></div>
      <div className="fld"><label htmlFor="pf-about">What it does</label><textarea id="pf-about" rows={3} value={about} maxLength={200} onChange={(e) => setAbout(e.target.value)} /></div>
      <div className="fld"><label htmlFor="pf-author">Author, shown with the pack</label><input type="text" id="pf-author" value={author} maxLength={60} onChange={(e) => setAuthor(e.target.value)} /></div>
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
      {left}
    </Shell>
  );
}
