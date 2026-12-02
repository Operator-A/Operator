"use client";
// A business's own packs (packs slice 6), to the approved mockup: the Upload a pack sheet on the Packs page, Download
// and Remove on an own pack's page, and the pieces the Export page shares (exportPage.tsx). Every check runs on the
// server, in code (core/pack-upload-rules.ts, core/pack-export-rules.ts), through owner-only server actions
// (dashboard/packActions.ts); this side only holds what the owner typed and hands back the file.
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, useTransition } from "react";
import { packHref } from "@/core/pack-market-view";
import { Shell, useSheet } from "./packSheet";

type Check = { ok: true; id: string; name: string; holds: string[]; text: string } | { ok: false; problems: string[]; text: string };

const MAX = 200_000;
const kb = (n: number) => `${Math.max(1, Math.round(n / 1000))} KB`;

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
