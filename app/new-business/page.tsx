import Link from "next/link";
import { redirect } from "next/navigation";
import { requireSession } from "@/dashboard/data";
import { atLeast } from "@/core/roles";
import { loadBusiness } from "@/core/business";
import { UNKNOWN_BUSINESS, initials } from "@/core/business-rules";
import { NEW_BUSINESS_LIMITS } from "@/core/new-business-rules";
import { extensions } from "@/core/extensions";
import { createBusiness } from "@/dashboard/businessActions";
import { CreateBusinessButton } from "@/dashboard/components/businessPick";
import { Icon } from "@/dashboard/components/Icon";

export const metadata = { title: "New business · Control Room" };

// New business (business switcher slice 2, ported from the approved mockup, decided 2026-12-03): an owner makes another
// business under their own sign-in. It starts empty, with its own plan on the hosted edition, and opens on setup.
export default async function NewBusiness({ searchParams }: { searchParams: Promise<{ problem?: string }> }) {
  const [me, biz, sp] = await Promise.all([requireSession(), loadBusiness().catch(() => UNKNOWN_BUSINESS), searchParams]);
  if (!atLeast(me.role, "owner")) redirect("/");
  const problem = typeof sp.problem === "string" ? sp.problem.slice(0, 200) : null;
  return (
    <div className="page">
      <div className="ws nb-ws">
        <header className="topbar">
          <span className="brand">
            <span className="brand-mark">{initials(biz.name)}</span>
            <span className="biz-name"><b>{biz.name}</b><span className="muted">Mission control</span></span>
          </span>
          <div className="top-right"><span className="hp-me" aria-hidden>{me.email.slice(0, 1).toUpperCase()}</span></div>
        </header>
        <main className="nb-main">
          <div className="nb-col">
            <Link href="/" className="nb-back"><Icon name="chevron-left" size={14} />Back to {biz.name}</Link>
            <div className="nb-head">
              <h1>New business</h1>
              <p>Its own crew, connections and Claude key, under your sign-in. Nothing is copied from {biz.name}.</p>
            </div>
            <form action={createBusiness} className="nb-form">
              <div className="nb-field">
                <label htmlFor="nb-name">Business name</label>
                <input id="nb-name" name="name" type="text" required maxLength={NEW_BUSINESS_LIMITS.nameMax} placeholder="e.g. Northside Ceramics" autoComplete="organization" />
              </div>
              {problem && <p className="nb-problem" role="alert">{problem}</p>}
              {extensions.newBusinessPlan && (
                <div className="nb-plan"><Icon name="credit-card" size={18} /><span>{planLine(extensions.newBusinessPlan)}</span></div>
              )}
              <div className="nb-actions">
                <CreateBusinessButton />
                <Link href="/" className="nb-cancel">Cancel</Link>
              </div>
            </form>
            <div className="nb-next">
              <h2>What happens next</h2>
              <ol>
                <li>You&rsquo;re its owner, and the app opens on it.</li>
                <li>Setup: name and website, your tools, your brand book, then your first job.</li>
                <li><span className="wide-only">Switch back any time from the business name at the top left.</span><span className="phone-only">Switch back any time from the top of the menu.</span></li>
              </ol>
            </div>
          </div>
        </main>
      </div>
    </div>
  );
}

/** "Its own plan." in bold, then the rest of the edition's line. */
function planLine(line: string) {
  const i = line.indexOf(". ");
  return i > 0 ? <><b>{line.slice(0, i + 1)}</b> {line.slice(i + 2)}</> : line;
}
