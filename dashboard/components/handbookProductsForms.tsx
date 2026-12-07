"use client";
// The Products and prices chapter's controls (handbook slice 2, docs/product-facts.md), to the approved mockup's
// "Products and prices": collection chips that turn on and off, product field chips with "+ Add a field", and the
// offer terms with Edit. Each change saves at once through saveProductFacts (owner only, checked again on the
// server, audited); the server action revalidates the page. Nothing typed here is a product fact.
import { useOptimistic, useState, useTransition } from "react";
import type { ActionResult } from "@/dashboard/actions";
import { Toast } from "./client";
import { addField, fieldLabel, toggleCollection, type CollectionChoice } from "@/core/product-facts-rules";

type Facts = { productCollections: string[]; productFields: string[]; offerTerms: string };
type Save = (f: { productCollections: string; productFields: string; offerTerms: string }) => Promise<ActionResult>;
const asEdit = (f: Facts) => ({ productCollections: f.productCollections.join(", "), productFields: f.productFields.join(", "), offerTerms: f.offerTerms });

function useSave(save: Save) {
  const [toast, setToast] = useState<ActionResult | null>(null);
  const [busy, start] = useTransition();
  const run = (f: Facts, before?: () => void) => start(async () => {
    before?.();
    let r: ActionResult;
    try { r = await save(asEdit(f)); } catch (e) { r = { ok: false, text: e instanceof Error ? e.message : "Something went wrong." }; }
    if (!r.ok) setToast(r);
  });
  return { busy, run, toast: <Toast t={toast} onDone={() => setToast(null)} />, say: (text: string) => setToast({ ok: false, text }) };
}

const TICK = <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" aria-hidden="true"><path d="M5 12l5 5 9-10" /></svg>;

/** Collections agents may talk about: every collection in the store as a chip, chosen ones dark with a tick. */
export function CollectionChips({ facts, choices, canEdit, save }: { facts: Facts; choices: CollectionChoice[]; canEdit: boolean; save: Save }) {
  const [on, setOn] = useOptimistic(facts.productCollections);
  const { busy, run, toast, say } = useSave(save);
  const tap = (handle: string) => {
    const t = toggleCollection(on, handle);
    if ("problem" in t) return say(t.problem);
    run({ ...facts, productCollections: t.list }, () => setOn(t.list));
  };
  return (
    <div className="hbp-chips" aria-busy={busy}>
      {choices.map((c) => {
        const chosen = on.includes(c.handle);
        return (
          <button key={c.handle} type="button" className={`hbp-col${chosen ? " on" : ""}${c.gone ? " gone" : ""}`} aria-pressed={chosen} disabled={!canEdit}
            title={!canEdit ? "Only an owner can change this" : c.gone ? "Not in your store any more. Tap to take it off." : c.products != null ? `${c.products} product${c.products === 1 ? "" : "s"}` : undefined}
            onClick={() => tap(c.handle)}>
            {c.title}{chosen && TICK}
          </button>
        );
      })}
      {toast}
    </div>
  );
}

/** Product fields agents may use: Shopify metafields as chips (tap × to take one off) and "+ Add a field". */
export function FieldChips({ facts, canEdit, save }: { facts: Facts; canEdit: boolean; save: Save }) {
  const [fields, setFields] = useOptimistic(facts.productFields);
  const [adding, setAdding] = useState(false), [raw, setRaw] = useState("");
  const { busy, run, toast, say } = useSave(save);
  const add = () => {
    const a = addField(fields, raw);
    if ("problem" in a) return say(a.problem);
    run({ ...facts, productFields: a.list }, () => setFields(a.list));
    setRaw(""); setAdding(false);
  };
  const drop = (f: string) => { const list = fields.filter((x) => x !== f); run({ ...facts, productFields: list }, () => setFields(list)); };
  return (
    <div className="hbp-chips" aria-busy={busy}>
      {fields.map((f) => (
        <span key={f} className="hbp-field" title={f}>
          {fieldLabel(f)}
          {canEdit && <button type="button" className="hbp-x" aria-label={`Take ${fieldLabel(f)} off`} onClick={() => drop(f)}>×</button>}
        </span>
      ))}
      {!fields.length && !adding && <span className="hbp-hint">No fields yet: agents read each product’s name, description, type, tags and price.</span>}
      {canEdit && (adding
        ? <span className="hbp-add">
            <input className="input" autoFocus value={raw} maxLength={120} placeholder="custom.origin" aria-label="Field, as namespace.key" onChange={(e) => setRaw(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") add(); if (e.key === "Escape") setAdding(false); }} />
            <button type="button" className="btn dark sm" disabled={!raw.trim()} onClick={add}>Add</button>
          </span>
        : <button type="button" className="hbp-link" onClick={() => setAdding(true)}>+ Add a field</button>)}
      {toast}
    </div>
  );
}

/** Offer terms: the owner's own words, shown as written, with Edit. */
export function OfferTerms({ facts, max, canEdit, save }: { facts: Facts; max: number; canEdit: boolean; save: Save }) {
  const [editing, setEditing] = useState(false), [text, setText] = useState(facts.offerTerms);
  const [toast, setToast] = useState<ActionResult | null>(null);
  const [busy, start] = useTransition();
  const go = () => start(async () => {
    let r: ActionResult;
    try { r = await save(asEdit({ ...facts, offerTerms: text })); } catch (e) { r = { ok: false, text: e instanceof Error ? e.message : "Something went wrong." }; }
    setToast(r); if (r.ok) setEditing(false);
  });
  const shown = editing ? text : facts.offerTerms;
  return (
    <>
      <span className="hbp-st"><b>Offer terms</b>{canEdit && !editing && <button type="button" className="hbp-link" onClick={() => { setText(facts.offerTerms); setEditing(true); }}>Edit</button>}</span>
      {editing
        ? <>
            <textarea className="input" rows={6} value={text} maxLength={max} aria-label="Offer terms" placeholder={"Free shipping over $60.\nMinimum order 12 units.\nMore at https://example.com/for-business"} onChange={(e) => setText(e.target.value)} />
            <span className="row" style={{ gap: 8, justifyContent: "flex-end" }}>
              <button type="button" className="btn ghost sm" disabled={busy} onClick={() => setEditing(false)}>Cancel</button>
              <button type="button" className="btn dark sm" disabled={busy || text === facts.offerTerms} onClick={go}>{busy ? "Saving…" : "Save"}</button>
            </span>
          </>
        : <p className="hbp-terms">{facts.offerTerms || "None yet. Minimums, sizes, terms and the page to send people to, in your own words."}</p>}
      <span className="hbp-foot">Your own words · {shown.length.toLocaleString("en-US")} of {max.toLocaleString("en-US")} characters · plain text, links start with https://</span>
      <Toast t={toast} onDone={() => setToast(null)} />
    </>
  );
}
