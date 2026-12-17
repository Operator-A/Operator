// Settings > Businesses > Remove (remove a business slice 2, docs/tenancy.md "Removing a business", decided 2026-12-16):
// what goes, counted in code, and the typed-name confirm. Owners of the admin business only; the admin business has no
// confirm page. The server checks everything again on Remove (core/remove-business.ts).
import Link from "next/link";
import { notFound } from "next/navigation";
import { getTz, requireSession } from "@/dashboard/data";
import { businessPreview } from "@/core/remove-business";
import { removeBusinessNow } from "@/dashboard/businessAdminActions";
import { RemoveBusinessForm } from "@/dashboard/components/removeBusinessForm";

export default async function RemoveBusinessPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const [{ id }, sp, me, tz] = await Promise.all([params, searchParams, requireSession(), getTz()]);
  const found = await businessPreview(me, id).catch(() => null);
  if (!found || found.line.admin) notFound();
  const { line, size } = found;
  const problem = typeof sp.problem === "string" ? sp.problem.slice(0, 240) : null;
  const made = new Date(line.createdAt).toLocaleString("en-US", { timeZone: tz, month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
  const n = (v: number, one: string, many: string) => ({ v: v.toLocaleString("en-US"), w: v === 1 ? one : many });
  const goes = [n(size.people, "person", "people"), n(size.jobs, "job", "jobs"), n(size.runs, "run", "runs"), n(size.connections, "connection", "connections"), n(size.files, "file", "files"), n(size.rows, "row in all", "rows in all")];
  return (
    <>
      <Link className="btn ghost sm" href="/settings/businesses" style={{ alignSelf: "flex-start" }}>
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m15 18-6-6 6-6" /></svg>
        Businesses
      </Link>
      <div className="set-head">
        <h2 className="set-head-t" style={{ fontSize: 24, fontWeight: 800 }}>Remove {line.name || "this business"}?</h2>
        <span className="sub">Made {made}{line.ownerEmail ? ` by ${line.ownerEmail}` : ""}. This can’t be undone.</span>
      </div>
      <div className="card set-card pad">
        <span className="card-t">What goes</span>
        <div className="biz-goes">
          {goes.map((g) => <div key={g.w}><b>{g.v}</b><span>{g.w}</span></div>)}
        </div>
        <ul className="biz-notes">
          <li>Its people lose access. Their sign-in stays if they’re in another business.</li>
          <li>Its saved keys and sign-ins are destroyed with it.</li>
          <li>Apps it connected (Shopify, Google and others) aren’t disconnected there.</li>
          {line.mine && <li className="biz-warn">You’re a member of this business.</li>}
        </ul>
      </div>
      <RemoveBusinessForm id={line.id} name={line.name} problem={problem} action={removeBusinessNow} />
    </>
  );
}
