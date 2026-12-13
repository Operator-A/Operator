"use client";
// The Inbox's department picker (inbox slice 1): a plain select that moves to the Inbox's address for that department.
// Navigation only, no server action, so nothing is refreshed.
import { useRouter } from "next/navigation";
import { useTransition } from "react";
import { Select } from "@/dashboard/components/select";

export function DeptPick({ value, options, hrefs }: { value: string; options: { id: string; name: string }[]; hrefs: Record<string, string> }) {
  const router = useRouter();
  const [busy, start] = useTransition();
  return (
    <>
      <label htmlFor="ibx-dept" className="ibx-sr">Department</label>
      <Select id="ibx-dept" size="sm" title="Department" className="ibx-dept" value={value} disabled={busy} onChange={(v) => { const h = hrefs[v]; if (h) start(() => router.push(h)); }} options={[{ value: "", label: "All departments" }, ...options.map((o) => ({ value: o.id, label: o.name }))]} />
    </>
  );
}
