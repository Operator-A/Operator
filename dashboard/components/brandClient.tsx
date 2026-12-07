"use client";
// The brand book's two client pieces (docs/handbook.md, slice 2): Copy prompt, and the Edit form, laid out from
// the section's shape in code. The form saves a draft through saveBrandForm, which checks every field again.
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import type { Field, Fields } from "@/core/handbook-rules";
import { saveBrandForm } from "@/dashboard/brandActions";

/** Puts a prompt on the clipboard (a click is needed for that), and says so. */
export function CopyPrompt({ text, label = "Copy a prompt", cls = "bb-btn sm" }: { text: string; label?: string; cls?: string }) {
  const [done, setDone] = useState<"" | "ok" | "no">("");
  const copy = async () => {
    try { await navigator.clipboard.writeText(text); setDone("ok"); } catch { setDone("no"); }
    setTimeout(() => setDone(""), 2500);
  };
  return <button type="button" className={cls} onClick={copy}>{done === "ok" ? "Copied" : done === "no" ? "Couldn't copy" : label}</button>;
}

type Val = string | string[] | Fields[] | undefined;
const asText = (v: unknown) => (Array.isArray(v) ? v.join("\n") : v == null ? "" : String(v));

/** One input for one field of the shape. */
function Input({ f, value, onChange, id }: { f: Field; value: Val; onChange: (v: Val) => void; id: string }) {
  const req = !("optional" in f && f.optional);
  const label = <label htmlFor={id} className="bb-fl">{f.label}{req ? "" : " (optional)"}</label>;
  if (f.kind === "group") {
    const list = (Array.isArray(value) ? value : []) as Fields[];
    const set = (i: number, k: string, v: Val) => onChange(list.map((r, j) => (j === i ? { ...r, [k]: v } : r)));
    return (
      <fieldset className="bb-group">
        <legend className="bb-fl">{f.label} <span className="bb-meta">at most {f.maxItems}</span></legend>
        {list.map((r, i) => (
          <div key={i} className="bb-grow">
            <div className="bb-top"><b>{f.label.replace(/s$/, "")} {i + 1}</b><button type="button" className="bb-btn sm" onClick={() => onChange(list.filter((_, j) => j !== i))}>Remove</button></div>
            {f.fields.map((x) => <Input key={x.key} f={x} id={`${id}-${i}-${x.key}`} value={r[x.key] as Val} onChange={(v) => set(i, x.key, v)} />)}
          </div>
        ))}
        {list.length < f.maxItems && <button type="button" className="bb-btn sm" onClick={() => onChange([...list, {}])}>Add {f.label.replace(/s$/, "").toLowerCase()}</button>}
      </fieldset>
    );
  }
  if (f.kind === "list") {
    return <div className="bb-field">{label}<textarea id={id} rows={Math.min(6, f.maxItems)} value={asText(value)} onChange={(e) => onChange(e.target.value)} /><span className="bb-meta">One per line, at most {f.maxItems}, each up to {f.max} characters.</span></div>;
  }
  if (f.kind === "color" || f.kind === "colors") {
    return <div className="bb-field">{label}<input id={id} value={asText(value)} placeholder={f.kind === "color" ? "#1A2B3C" : "#1A2B3C, #F2F2F4"} onChange={(e) => onChange(e.target.value)} /></div>;
  }
  const long = f.max > 200;
  return (
    <div className="bb-field">{label}
      {long ? <textarea id={id} rows={f.max > 600 ? 6 : 3} maxLength={f.max} value={asText(value)} onChange={(e) => onChange(e.target.value)} /> : <input id={id} maxLength={f.max} value={asText(value)} onChange={(e) => onChange(e.target.value)} />}
    </div>
  );
}

export function BrandForm({ section, shape, initial, doneHref }: { section: string; shape: readonly Field[]; initial: Fields; doneHref: string }) {
  const [vals, setVals] = useState<Fields>(() => ({ ...initial }));
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, start] = useTransition();
  const router = useRouter();
  const save = (e: React.FormEvent) => {
    e.preventDefault();
    start(async () => {
      const r = await saveBrandForm(section, JSON.stringify(vals));
      setMsg(r);
      if (r.ok) router.push(doneHref);
    });
  };
  return (
    <form className="bb-form" onSubmit={save}>
      {shape.map((f) => <Input key={f.key} f={f} id={`bb-${f.key}`} value={vals[f.key] as Val} onChange={(v) => setVals((o) => ({ ...o, [f.key]: v }))} />)}
      <div className="bbp-btns">
        <button type="submit" className="bb-btn dark" disabled={busy}>{busy ? "Saving…" : "Save as a draft"}</button>
        <Link href={doneHref} className="bb-btn">Cancel</Link>
      </div>
      {msg && <p className={`bb-msg${msg.ok ? "" : " no"}`} role="status">{msg.text}</p>}
    </form>
  );
}
