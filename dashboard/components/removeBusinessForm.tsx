"use client";
// Settings > Businesses > Remove: type the business's exact name, then Remove business (remove a business slice 2). The
// button stays off until the name matches; the server checks the name again against the business's own row.
import { useState } from "react";
import Link from "next/link";
import { useFormStatus } from "react-dom";
import { nameMatches } from "@/core/remove-business-rules";

function Go({ ready }: { ready: boolean }) {
  const { pending } = useFormStatus();
  return <button className={ready ? "btn" : "btn ghost"} disabled={!ready || pending} style={ready ? { background: "var(--red-ink)", color: "#fff" } : undefined}>{pending ? "Removing…" : "Remove business"}</button>;
}

export function RemoveBusinessForm({ id, name, problem, action }: { id: string; name: string; problem: string | null; action: (f: FormData) => Promise<void> }) {
  const [typed, setTyped] = useState("");
  const ready = nameMatches(typed, name);
  return (
    <form action={action} className="stack" style={{ gap: 12 }}>
      <input type="hidden" name="id" value={id} />
      <label htmlFor="remove-typed" style={{ fontSize: 14, fontWeight: 600 }}>Type <b>{name}</b> to confirm</label>
      <input id="remove-typed" name="typed" className="input biz-type" autoComplete="off" spellCheck={false} placeholder={name} value={typed} onChange={(e) => setTyped(e.target.value)} />
      {problem && <span role="alert" style={{ fontSize: 13, color: "var(--red-ink)" }}>{problem}</span>}
      <div className="row wrap" style={{ gap: 10 }}>
        <Go ready={ready} />
        <Link className="btn ghost" href="/settings/businesses">Cancel</Link>
      </div>
    </form>
  );
}
