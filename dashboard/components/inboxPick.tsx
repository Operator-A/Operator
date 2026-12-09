"use client";
// The Inbox's department picker (inbox slice 1): a plain select that moves to the Inbox's address for that department.
// Navigation only, no server action, so nothing is refreshed.
import { useRouter } from "next/navigation";
import { useTransition } from "react";

export function DeptPick({ value, options, hrefs }: { value: string; options: { id: string; name: string }[]; hrefs: Record<string, string> }) {
  const router = useRouter();
  const [busy, start] = useTransition();
  return (
    <>
      <label htmlFor="ibx-dept" className="ibx-sr">Department</label>
      <select id="ibx-dept" className="ibx-dept" value={value} disabled={busy} onChange={(e) => { const h = hrefs[e.target.value]; if (h) start(() => router.push(h)); }}>
        <option value="">All departments</option>
        {options.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}
      </select>
    </>
  );
}
