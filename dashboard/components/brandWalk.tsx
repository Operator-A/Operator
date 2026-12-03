"use client";
// The walk's Keep and continue (brand book onboarding slice 2, decided 2026-12-03): keeps the waiting draft (owner
// only, checked again by keepBrand) and moves on to the next open section. The action revalidates; the browser only
// navigates, never refreshes (docs/speed.md).
import Link from "next/link";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { keepBrand } from "@/dashboard/brandActions";

export function WalkKeep({ draftId, owner, next, editHref, finish }: { draftId: string | null; owner: boolean; next: string; editHref: string; finish?: () => Promise<{ ok: boolean; href?: string }> }) {
  const [msg, setMsg] = useState("");
  const [busy, run] = useTransition();
  const router = useRouter();
  const can = !!draftId && owner;
  const keep = () => run(async () => {
    if (!draftId) return;
    const r = await keepBrand(draftId);
    if (!r.ok) { setMsg(r.text); return; }
    // the walk's last section in setup also ends setup, as Finish later does
    const href = finish ? (await finish()).href ?? next : next;
    if (href.startsWith("/") && !href.startsWith("//")) router.push(href);
  });
  return (
    <>
      <div className="bw-btns">
        <button type="button" className={`bw-keep${can ? " on" : ""}`} disabled={!can || busy} title={draftId && !owner ? "Only an owner can keep a draft" : undefined} onClick={keep}>{busy ? "Keeping…" : "Keep and continue"}</button>
        {draftId ? <Link href={editHref} className="bw-edit on">Edit</Link> : <span className="bw-edit">Edit</span>}
      </div>
      {draftId && !owner && <span className="bw-p">An owner keeps each section.</span>}
      {msg && <span className="bb-msg no" role="status">{msg}</span>}
    </>
  );
}
