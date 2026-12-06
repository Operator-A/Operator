// After installing OPERATOR on Shopify (one-click Shopify connect, slice 4, docs/shopify-connect.md). The callback kept
// only a claim: the store's name, sealed, for CLAIM_MINUTES, and no token. Signed out: sign in, or make an account.
// Signed in as an owner: Connect sends them through Shopify once more (Shopify skips its screen for an app already
// allowed) and the store connects to the business they are signed in to. A person in several businesses picks one
// when they sign in (/auth/pick); "Use another business" signs out and back in to pick again.
// Slice 5b: Make my account opens /shopify/signup, which needs no sign-up code while the claim is fresh.
import { cookies } from "next/headers";
import { SESSION_COOKIE } from "@/dashboard/session";
import { memberFromCookie } from "@/dashboard/data";
import { withOrg } from "@/core/tenancy";
import { loadBusiness } from "@/core/business";
import { settings } from "@/core/settings";
import { extensions } from "@/core/extensions";
import { SHOPIFY_CLAIM_COOKIE, readShopifyClaim } from "@/integrations/mcp";
import { CLAIM_MINUTES, claimView } from "@/core/shopify-oauth-rules";
import { claimWithAnotherBusiness } from "./actions";

/** Shopify's sign-ins on its connection page (connections at a glance slice 1); a full page load out of this screen. */
const SHOPIFY_SIGN_INS = "/connections/shopify?tab=signins";

export const metadata = { title: "Connect your store · OPERATOR" };

const NEXT = encodeURIComponent("/shopify/claim");

export default async function ShopifyClaim({ searchParams }: { searchParams: Promise<{ problem?: string }> }) {
  const [sp, jar] = await Promise.all([searchParams, cookies()]);
  const shop = readShopifyClaim(jar.get(SHOPIFY_CLAIM_COOKIE)?.value);
  const me = await memberFromCookie(jar.get(SESSION_COOKIE)?.value);
  const here = me ? await withOrg(me.orgId, async () => {
    const [b, s] = await Promise.all([loadBusiness(), settings()]);
    return { role: me.role, business: b.name || "your business", store: s.shopifyDomain || null };
  }) : null;
  const v = claimView(shop, here);
  const problem = sp.problem ? String(sp.problem).slice(0, 200) : null;
  // slice 5b: the hosted edition makes the account from the claim, with no sign-up code
  const signup = !!(extensions.SignupPage && extensions.shopifyBilling);
  return (
    <main className="claim">
      <section className="claim-card">
        {problem && <p className="claim-problem" role="alert">{problem}</p>}
        {v.kind === "expired" && (
          <>
            <h1>This link has run out</h1>
            <p className="claim-lede">Open OPERATOR from Shopify admin, Settings, Apps, and tap Open OPERATOR to finish. Shopify won’t ask again.</p>
          </>
        )}
        {v.kind === "signin" && (
          <>
            <Marks />
            <div className="claim-head">
              <h1>OPERATOR is installed on {v.shop}</h1>
              <p className="claim-lede">Sign in, or make your account, and we’ll connect the store to your business. Agents start with read access only.</p>
            </div>
            <div className="claim-btns">
              {signup && <a className="claim-btn" href="/shopify/signup">Make my account</a>}
              <a className={signup ? "claim-btn soft" : "claim-btn"} href={`/login?next=${NEXT}`}>{signup ? "I have an account, sign in" : "Sign in"}</a>
            </div>
            <p className="claim-note">Nothing from your store is kept until you pick a business. This link works for {CLAIM_MINUTES} minutes; after that, open OPERATOR from Shopify admin, Apps.</p>
          </>
        )}
        {v.kind === "connect" && (
          <>
            <Marks />
            <div className="claim-head">
              <h1>Connect {v.shop} to {v.business}?</h1>
              <p className="claim-lede">{v.replaces
                ? `${v.business} already has ${v.replaces}. Disconnect it on Connections first, or use another business.`
                : "Shopify won’t ask again: you allowed OPERATOR when you installed it. Agents start with read access only."}</p>
            </div>
            <div className="claim-btns">
              {v.replaces
                ? <a className="claim-btn" href={SHOPIFY_SIGN_INS}>Open Connections</a>
                : <a className="claim-btn" href={`/shopify/install?shop=${encodeURIComponent(v.shop)}`}>Connect to {v.business}</a>}
              <form action={claimWithAnotherBusiness}><button type="submit" className="claim-btn soft">Use another business</button></form>
            </div>
            <p className="claim-note">Only an owner can connect a store. If you own more than one business, signing in again lets you pick.</p>
          </>
        )}
        {v.kind === "not_owner" && (
          <>
            <div className="claim-head">
              <h1>Only an owner can connect a store</h1>
              <p className="claim-lede">You’re signed in to {v.business}, but not as an owner. Ask its owner to open OPERATOR from Shopify admin, Apps, or sign in to a business you own.</p>
            </div>
            <div className="claim-btns">
              <form action={claimWithAnotherBusiness}><button type="submit" className="claim-btn">Use another business</button></form>
            </div>
          </>
        )}
      </section>
    </main>
  );
}

/** OPERATOR's mark, an arrow, and a store: the picture at the top of the card (mockup, slice 4). */
function Marks() {
  return (
    <div className="claim-marks" aria-hidden="true">
      <span className="claim-o">O</span>
      <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><path d="M5 12h14M13 6l6 6-6 6" /></svg>
      <span className="claim-store">
        <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M6 7h12l-1 13H7L6 7z" /><path d="M9 7a3 3 0 0 1 6 0" /></svg>
      </span>
    </div>
  );
}
