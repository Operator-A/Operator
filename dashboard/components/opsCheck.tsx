"use client";
// The Ops check panel at the top of Activity (docs/ops.md, mockup "OPERATOR Ops check", Main and Phone boards).
// Fix now, then Worth a look, then what was checked and is fine (folded). A fix is a link; Not now (the owner's,
// hideOpsRow) keeps the row hidden 7 days or until what it says changes. On a phone each row is one line that opens a sheet with its fix.
import Link from "next/link";
import { useEffect, useState, useTransition } from "react";
import type { ActionResult } from "../actions";
import { hideOpsRow } from "../opsActions";
import type { Finding, Fine, OpsFix } from "@/core/ops-rules";
import { Toast } from "./client";
import { useSwipeDown } from "./sheetTouch";

export function OpsCheck({ findings, fine, checkedAt, owner }: { findings: Finding[]; fine: Fine[]; checkedAt: string; owner: boolean }) {
  const [gone, setGone] = useState<Record<string, true>>({});
  const [toast, setToast] = useState<ActionResult | null>(null);
  const [sheet, setSheet] = useState<Finding | null>(null);
  const swipe = useSwipeDown<HTMLDivElement>({ onClose: () => setSheet(null), media: "(max-width: 720px)" });
  const [fineOpen, setFineOpen] = useState(false);
  const [busy, start] = useTransition();
  useEffect(() => {
    if (!sheet) return;
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") setSheet(null); };
    window.addEventListener("keydown", esc); return () => window.removeEventListener("keydown", esc);
  }, [sheet]);

  const rows = findings.filter((x) => !gone[x.hideKey]);
  const fix = rows.filter((x) => x.level === "fix"), look = rows.filter((x) => x.level === "look");
  const hide = (row: Finding) => setGone((g) => ({ ...g, [row.hideKey]: true }));

  const later = (row: Finding) => {
    setSheet(null); hide(row);
    start(async () => {
      const res = await hideOpsRow(row.hideKey, row.title).catch(() => ({ ok: false, text: "Couldn’t save that. Try again." }));
      if (!res.ok) { setGone((g) => { const n = { ...g }; delete n[row.hideKey]; return n; }); setToast(res); return; }
      setToast(res);
    });
  };
  const button = (f: OpsFix, cls: string) => <Link key={f.label} href={f.href} className={cls} onClick={() => setSheet(null)}>{f.label}</Link>;

  const row = (r: Finding) => (
    <div key={r.hideKey} className={`ops-row ${r.level}`}>
      <i aria-hidden="true" />
      <span className="ops-txt"><b>{r.title}</b><span className="ops-why">{r.why}</span></span>
      <span className="ops-acts">
        {button(r.fix, r.level === "fix" ? "ops-btn dark" : "ops-btn")}
        {r.fix2 && button(r.fix2, "ops-btn")}
        {owner && <button type="button" className="ops-later" onClick={() => later(r)} disabled={busy}>Not now</button>}
      </span>
      <button type="button" className="ops-tap" onClick={() => setSheet(r)} aria-label={`${r.title}: see the fix`}><span aria-hidden="true">›</span></button>
    </div>
  );

  return (
    <section className="ops" id="ops" aria-label="Ops check">
      <div className="ops-head">
        <h2>Ops check</h2>
        <span className="ops-pills">
          {fix.length > 0 && <span className="ops-pill fix">{fix.length} to fix</span>}
          {look.length > 0 && <span className="ops-pill look">{look.length} to look at</span>}
        </span>
        <span className="ops-at">Checked {checkedAt}</span>
      </div>

      {fix.length > 0 && <span className="ops-lbl fix">Fix now</span>}
      {fix.map(row)}
      {!fix.length && <span className="ops-none">Nothing to fix. Every job can do its work.</span>}
      {look.length > 0 && <span className="ops-lbl look">Worth a look</span>}
      {look.map(row)}

      {fine.length > 0 && (
        <>
          <button type="button" className="ops-fine" onClick={() => setFineOpen((o) => !o)} aria-expanded={fineOpen}>
            <i aria-hidden="true" />Checked and fine: {fine.length} check{fine.length === 1 ? "" : "s"}<span aria-hidden="true">{fineOpen ? "▴" : "▾"}</span>
          </button>
          {fineOpen && <div className="ops-fine-grid">{fine.map((f) => <span key={f.k}><b>{f.k}</b> · {f.v}</span>)}</div>}
        </>
      )}

      {sheet && (
        <div className="ops-sheet-bg" onClick={() => setSheet(null)}>
          <div ref={swipe} className="ops-sheet" role="dialog" aria-modal="true" aria-label={sheet.title} onClick={(e) => e.stopPropagation()}>
            <span className="ops-grab" aria-hidden="true" />
            <span className={`ops-lbl ${sheet.level}`}>{sheet.level === "fix" ? "Fix now" : "Worth a look"}</span>
            <h3>{sheet.title}</h3>
            <p>{sheet.why}</p>
            {button(sheet.fix, "ops-btn dark big")}
            {sheet.fix2 && button(sheet.fix2, "ops-btn big")}
            <span className="ops-sheet-row">
              {owner && <button type="button" className="ops-btn big" onClick={() => later(sheet)} disabled={busy}>Not now</button>}
              <button type="button" className="ops-btn big" onClick={() => setSheet(null)}>Close</button>
            </span>
          </div>
        </div>
      )}
      <Toast t={toast} onDone={() => setToast(null)} />
    </section>
  );
}
