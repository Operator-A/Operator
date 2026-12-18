"use client";
// The job desk's taps (picture references slice 2, decided 2026-12-15, mockup "Picture references and job desk", boards
// "Job page with desk" and "Phone desk"): the owner's upload, Take off, Put on desk for a run's file or a step's words, and
// the phone's Run / Desk / Runs tabs. Each tap is one owner action that redraws the page itself (no router refresh).
import { useState, useTransition, type ReactNode } from "react";
import { Toast } from "@/dashboard/components/client";
import type { ActionResult } from "@/dashboard/actions";
import { finishDeskUpload, putFileOnDesk, putStepWordsOnDesk, startDeskUpload, takeDeskFileOff } from "@/dashboard/jobmapActions";
import { DESK_UPLOAD_TYPES, DESK_UPLOAD_WORDS } from "@/core/job-desk-rules";

type Res = { ok: boolean; text: string };
const run = async (f: () => Promise<Res>): Promise<Res> => { try { return await f(); } catch (e) { return { ok: false, text: e instanceof Error ? e.message : "Something went wrong." }; } };
const ACCEPT = [...DESK_UPLOAD_TYPES, ".md", ".csv", ".txt"].join(",");

/** + Upload (desktop header link) or the dashed Upload to desk tile (phone): sends the file to the slot code picked, then checks it. */
export function DeskUpload({ jobId, tile = false }: { jobId: string; tile?: boolean }) {
  const [busy, start] = useTransition();
  const [toast, setToast] = useState<ActionResult | null>(null);
  const go = (file: File | undefined) => file && start(async () => {
    const slot = await startDeskUpload(jobId, file.size, file.type, file.name).catch((e: unknown) => ({ ok: false as const, text: e instanceof Error ? e.message : "Something went wrong." }));
    if (!slot.ok) { setToast(slot); return; }
    const sent = await fetch(slot.url, { method: "PUT", headers: { "content-type": file.type || "text/plain", "x-upsert": "false" }, body: file }).catch(() => null);
    if (!sent?.ok) { setToast({ ok: false, text: "The upload didn’t go through. Try again." }); return; }
    setToast(await run(() => finishDeskUpload(jobId, slot.id, slot.ext, file.name)));
  });
  const input = <input type="file" accept={ACCEPT} aria-label="Upload to desk" disabled={busy} onChange={(e) => { go(e.target.files?.[0]); e.target.value = ""; }} />;
  return (
    <>
      {tile
        ? <label className={`jd-addtile${busy ? " busy" : ""}`}><span className="jd-plus" aria-hidden="true">+</span>{busy ? "Uploading…" : "Upload to desk"}<span className="jd-addsub">{DESK_UPLOAD_WORDS}</span>{input}</label>
        : <label className={`jd-add${busy ? " busy" : ""}`}>{busy ? "Uploading…" : "+ Upload"}{input}</label>}
      <Toast t={toast} onDone={() => setToast(null)} />
    </>
  );
}

/** Take off: the file leaves the desk (a step that still looks at it is stopped before its next run). */
export function TakeOff({ jobId, id, name, button = false }: { jobId: string; id: string; name: string; button?: boolean }) {
  const [busy, start] = useTransition();
  const [toast, setToast] = useState<ActionResult | null>(null);
  return (
    <>
      <button type="button" className={button ? "jd-offbtn" : "jd-off"} disabled={busy} aria-label={`Take ${name} off the desk`} onClick={() => start(async () => setToast(await run(() => takeDeskFileOff(jobId, id))))}>{busy ? "Taking off…" : "Take off"}</button>
      <Toast t={toast} onDone={() => setToast(null)} />
    </>
  );
}

/** Put on desk for one of a run's files, or a done step's words; "✓ On desk" once it is there. */
export function PutOnDesk({ jobId, runId, fileId, stepKey, on, as }: { jobId: string; runId: string; fileId?: string; stepKey?: string; on: boolean; as?: string }) {
  const [busy, start] = useTransition();
  const [toast, setToast] = useState<ActionResult | null>(null);
  const [done, setDone] = useState(false);
  if (on || done) return <span className="jd-on">✓ On desk{as ? ` as ${as}` : ""}</span>;
  const go = () => start(async () => {
    const r = await run(() => (fileId ? putFileOnDesk(jobId, runId, fileId) : putStepWordsOnDesk(jobId, runId, stepKey ?? "")));
    if (r.ok) setDone(true); else setToast(r);
  });
  return (
    <>
      <button type="button" className="jd-put" disabled={busy} onClick={go}>{busy ? "Putting on desk…" : "Put on desk"}</button>
      <Toast t={toast} onDone={() => setToast(null)} />
    </>
  );
}

/**
 * The phone's Recap / Run / Desk · n / Runs tabs (the Phone desk board; Recap from run recaps slice 1): one part of the job page
 * at a time; desktop shows all. A finished run opens on its recap.
 */
export function JobTabs({ desk, recap = false, children }: { desk: number | null; recap?: boolean; children: ReactNode }) {
  const [tab, setTab] = useState<"recap" | "run" | "desk" | "runs">(recap ? "recap" : "run");
  const tabs = [...(recap ? [["recap", "Recap"]] : []), ["run", recap ? "Steps" : "Run"], ...(desk === null ? [] : [["desk", `Desk · ${desk}`]]), ["runs", "Runs"]] as const;
  return (
    <>
      <nav className="jd-tabs phone-only" aria-label="Job page">
        {tabs.map(([k, label]) => <button key={k} type="button" className={tab === k ? "on" : ""} aria-pressed={tab === k} onClick={() => setTab(k as typeof tab)}>{label}</button>)}
      </nav>
      <div className="jb-split" data-tab={tab}>{children}</div>
    </>
  );
}
