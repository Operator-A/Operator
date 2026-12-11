// Today's Inbox strip (inbox slice 1), from the approved mockup's Today board: the first few Inbox cards, each with
// Open and one quick button (Approve for one approval card, Go for a hand-off plan), and See all. The same cards, the
// same order and the same actions as the Inbox itself (dashboard/inbox-rules.ts strip, quickOf).
import Link from "next/link";
import type { InboxRow } from "@/dashboard/inbox-rules";
import { INBOX_HREF, KIND_WORD, headline, inboxHref, quickOf, strip, whenLine } from "@/dashboard/inbox-rules";
import { ActionButton } from "@/dashboard/components/client";
import { approve } from "@/dashboard/actions";
import { goPlan } from "@/dashboard/handoffActions";

import type { ReactNode } from "react";

export function InboxStrip({ rows, now, approver, ops }: { rows: InboxRow[]; now: number; approver: boolean; ops?: ReactNode }) {
  const s = strip(rows);
  return (
    <section className="ov-card ibs" aria-label="Inbox">
      <div className="ibs-h"><h2>Inbox</h2><span>{headline(rows, now)}</span><span className="ibx-sp" />{s.total > 0 && <Link href={INBOX_HREF}>See all {s.total} ›</Link>}</div>
      {s.rows.length ? (
        <div className="ibs-grid">
          {s.rows.map((r) => {
            const c = r.card, q = approver ? quickOf(r) : "open";
            return (
              <div key={r.id} className="ibs-card">
                <span className="ibx-rk"><span className={`ibx-chip ${c.kind}`}>{KIND_WORD[c.kind]}</span><span>{c.who}</span></span>
                <b>{r.members ? `${c.title} · Approve all like this` : c.title}</b>
                <span className="ibx-when">{whenLine(c, now, !!r.members)}</span>
                <span className="ibs-btns">
                  {c.source === "learned" ? <Link href={inboxHref({ show: "learned" })} className="ibx-btn">Look</Link> : <Link href={inboxHref({ open: r.id })} className="ibx-btn">Open</Link>}
                  {q === "approve" && <ActionButton className="ibx-btn dark" busyLabel="Approving…" action={approve.bind(null, c.ref)}>Approve</ActionButton>}
                  {q === "go" && <ActionButton className="ibx-btn dark" action={goPlan.bind(null, c.ref)}>Go</ActionButton>}
                </span>
              </div>
            );
          })}
        </div>
      ) : <span className="ibs-none">All clear. New cards land in the Inbox.</span>}
      {ops}
    </section>
  );
}

/** The Ops check in one line, always last in the strip (docs/ops.md, slice 2): opens it on Activity. */
export function OpsLine({ fix, look }: { fix: number; look: number }) {
  return (
    <Link href="/activity#ops" className={`ibs-ops${fix ? " fix" : ""}`}>
      <i aria-hidden="true" /><b>{fix ? `Ops check: ${fix} to fix` : "Ops check: all clear"}</b>
      {look > 0 && <span>{look} to look at ›</span>}
    </Link>
  );
}

export const InboxStripSkel = () => <section className="ov-card ibs" aria-label="Inbox"><div className="ibs-h"><h2>Inbox</h2><span>Reading…</span></div></section>;
