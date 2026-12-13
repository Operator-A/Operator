"use client";
// Born teammates (docs/job-maps.md, jobs slice 3b): the owner's taps on the Team page and a teammate's page. Each is one
// server action; the page is redrawn by revalidatePath, never by a refresh from here.
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Toast } from "@/dashboard/components/client";
import type { ActionResult } from "@/dashboard/actions";
import { Select } from "@/dashboard/components/select";
import { editTeammateNow, makeTeammateNow, skipTeammateOffer, unTeammateNow } from "@/dashboard/teamActions";
import { TEAMMATE } from "@/core/teammate-rules";

type Res = { ok: boolean; text: string; href?: string };
const run = async (f: () => Promise<Res>): Promise<Res> => { try { return await f(); } catch (e) { return { ok: false, text: e instanceof Error ? e.message : "Something went wrong." }; } };

/** Name it, then Make it a teammate, or Not now. */
export function TeammateOffer({ doer, suggest }: { doer: string; suggest: string }) {
  const router = useRouter();
  const [name, setName] = useState(suggest);
  const [busy, start] = useTransition();
  const [toast, setToast] = useState<ActionResult | null>(null);
  const make = () => start(async () => { const r = await run(() => makeTeammateNow(doer, name)); setToast(r); if (r.ok && r.href) router.push(r.href); });
  const skip = () => start(async () => setToast(await run(() => skipTeammateOffer(doer))));
  return (
    <div className="tm-offer-form">
      <label className="tm-field">Name it<input value={name} maxLength={TEAMMATE.nameMax} onChange={(e) => setName(e.target.value)} /></label>
      <button type="button" className="jb-btn dark" disabled={busy || !name.trim()} onClick={make}>{busy ? "Saving…" : "Make it a teammate"}</button>
      <button type="button" className="jb-btn ghost tall" disabled={busy} onClick={skip}>Not now</button>
      <Toast t={toast} onDone={() => setToast(null)} />
    </div>
  );
}

/** Edit how it works: name, instructions, model. Applies in every job it works in. */
export function EditTeammate({ id, name, instructions, model, models }: { id: string; name: string; instructions: string; model: string; models: { id: string; label: string }[] }) {
  const [open, setOpen] = useState(false);
  const [f, setF] = useState({ name, instructions, model });
  const [busy, start] = useTransition();
  const [toast, setToast] = useState<ActionResult | null>(null);
  const save = () => start(async () => { const r = await run(() => editTeammateNow(id, f)); setToast(r); if (r.ok) setOpen(false); });
  if (!open) return <><button type="button" className="jb-btn tall" onClick={() => setOpen(true)}>Edit how it works</button><Toast t={toast} onDone={() => setToast(null)} /></>;
  return (
    <section className="jb-glass tm-box tm-edit" aria-label="Edit how it works">
      <label className="tm-field">Name<input value={f.name} maxLength={TEAMMATE.nameMax} onChange={(e) => setF({ ...f, name: e.target.value })} /></label>
      <label className="tm-field">How it’s done<textarea rows={6} value={f.instructions} maxLength={TEAMMATE.instructionsMax} onChange={(e) => setF({ ...f, instructions: e.target.value })} /></label>
      <div className="tm-field">Model<Select value={f.model} onChange={(v) => setF({ ...f, model: v })} options={models.map((m) => ({ value: m.id, label: m.label }))} label="Model" /></div>
      <p className="jb-sub">This changes it in every job it works in. Its reads and its one action stay as they are.</p>
      <div className="jb-row wrap">
        <button type="button" className="jb-btn dark" disabled={busy} onClick={save}>{busy ? "Saving…" : "Save"}</button>
        <button type="button" className="jb-btn ghost tall" disabled={busy} onClick={() => { setF({ name, instructions, model }); setOpen(false); }}>Cancel</button>
      </div>
      <Toast t={toast} onDone={() => setToast(null)} />
    </section>
  );
}

/** Back to a plain step, after a confirm. */
export function UnTeammate({ id, name }: { id: string; name: string }) {
  const router = useRouter();
  const [sure, setSure] = useState(false);
  const [busy, start] = useTransition();
  const [toast, setToast] = useState<ActionResult | null>(null);
  const go = () => start(async () => { const r = await run(() => unTeammateNow(id)); setToast(r); if (r.ok && r.href) router.push(r.href); });
  if (!sure) return <button type="button" className="jb-btn tall" onClick={() => setSure(true)}>Back to a plain step</button>;
  return (
    <div className="jb-row wrap">
      <span className="jb-sub">{name} stops being a teammate. Sure?</span>
      <button type="button" className="jb-btn dark" disabled={busy} onClick={go}>{busy ? "Saving…" : "Yes, a plain step"}</button>
      <button type="button" className="jb-btn ghost" disabled={busy} onClick={() => setSure(false)}>Keep it</button>
      <Toast t={toast} onDone={() => setToast(null)} />
    </div>
  );
}
