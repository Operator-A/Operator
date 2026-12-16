// Settings > Businesses (remove a business slice 2, docs/tenancy.md "Removing a business", decided 2026-12-16): every
// business on this deployment, for owners of the admin business only (not found for anyone else). Remove opens the
// confirm page; the admin business itself can't be removed.
import Link from "next/link";
import { notFound } from "next/navigation";
import { getTz, requireSession } from "@/dashboard/data";
import { listBusinesses } from "@/core/remove-business";
import { SectionHead } from "@/dashboard/components/settingsHead";

export default async function BusinessesPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const [sp, me, tz] = await Promise.all([searchParams, requireSession(), getTz()]);
  const rows = await listBusinesses(me).catch((e: unknown) => (e instanceof Error ? e.message : String(e)));
  if (rows === null) notFound();
  const removed = typeof sp.removed === "string" ? sp.removed.slice(0, 120) : null;
  const day = (at: string | null) => {
    if (!at) return "Never";
    const d = new Date(at), today = new Date().toLocaleDateString("en-US", { timeZone: tz });
    return d.toLocaleDateString("en-US", { timeZone: tz }) === today ? "Today" : d.toLocaleDateString("en-US", { timeZone: tz, month: "short", day: "numeric" });
  };
  const made = (at: string) => new Date(at).toLocaleString("en-US", { timeZone: tz, month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
  const people = (n: number) => (n === 1 ? "1 person" : `${n} people`);
  return (
    <>
      <SectionHead title="Businesses" sub="Every business on this OPERATOR. Only owners of this admin business see this page." />
      {removed && (
        <div className="biz-done" role="status">
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M20 6 9 17l-5-5" /></svg>
          <span>{removed} and all its data were removed. Logged on Audit.</span>
        </div>
      )}
      {typeof rows === "string" ? <div className="card set-card pad"><span className="sub">{rows}</span></div> : (
        <div className="card biz-list">
          <div className="biz-row biz-th" aria-hidden="true"><span>Business</span><span>Made</span><span>People</span><span>Last active</span><span /></div>
          {rows.map((b) => (
            <div key={b.id} className="biz-row">
              <div className="biz-name">
                <b>{b.name || "No name"}{b.admin && <span className="biz-tag">Admin</span>}</b>
                <span className="biz-sub">{b.ownerEmail ?? "No owner"}</span>
                <span className="biz-sub biz-line">Made {made(b.createdAt)} · {people(b.people)} · active {day(b.lastActive)}</span>
              </div>
              <span className="biz-cell">{made(b.createdAt)}</span>
              <span className="biz-cell">{b.people}</span>
              <span className="biz-cell">{day(b.lastActive)}</span>
              <div className="biz-act">
                {b.admin ? <span className="sub">Can’t remove</span> : <Link className="btn danger sm" href={`/settings/businesses/${b.id}`} aria-label={`Remove ${b.name}`}>Remove</Link>}
              </div>
            </div>
          ))}
        </div>
      )}
    </>
  );
}
