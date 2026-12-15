// Copyright Operator Enterprises and Technologies, LLC. Licensed under ee/LICENSE, not the AGPL-3.0.
// /shopify/signup (one-click Shopify connect slice 5b, docs/shopify-connect.md, decided 2026-12-02), in the onboarding look
// (.sb- in app/globals.css): making the account from a Shopify install with no sign-up code. The form goes to
// signUpFromShopify (ee/signup-actions.ts), which reads the claim from its cookie, never from the form.
import "server-only";
import { signUpFromShopify } from "./signup-actions";
import { nameFromShop } from "./signup-rules";

type Query = Readonly<Record<string, string | undefined>>;

function Bag({ size = 16 }: { size?: number }) {
  return <svg className="bag" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M6 7h12l-1 13H7L6 7z" /><path d="M9 7a3 3 0 0 1 6 0" /></svg>;
}
const Light = () => <>{[0, 1, 2].map((i) => <div key={i} aria-hidden className={`sb-light b${i}`} />)}</>;

/** /shopify/signup: the claim's store names the account; no sign-up code while the claim is fresh (mockup screen 1). */
export function ShopifySignupPage({ shop, query }: { shop: string; query: Query }) {
  if (query.sent) {
    return (
      <main className="sb-page"><Light />
        <section className="sb-card">
          <div className="sb-head">
            <h1>Check your email</h1>
            <p className="sb-lede">Your business is ready. We emailed a sign-in link to {query.sent.slice(0, 200)}. Open it on this device, and we’ll connect your store.</p>
          </div>
        </section>
      </main>
    );
  }
  return (
    <main className="sb-page"><Light />
      <form action={signUpFromShopify} className="sb-card sb-form">
        <div className="sb-marks" aria-hidden="true">
          <span className="sb-o">O</span>
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><path d="M5 12h14M13 6l6 6-6 6" /></svg>
          <span className="sb-store"><Bag size={20} /></span>
        </div>
        <div className="sb-head">
          <h1>Make your account for {shop}</h1>
          <p className="sb-lede">OPERATOR is free and open source. Your agents run on your own AI keys.</p>
        </div>
        {query.problem && <p className="sb-problem" role="alert">{query.problem.slice(0, 200)}</p>}
        <label className="sb-field">Your business’s name<input name="business" type="text" required maxLength={120} autoComplete="organization" defaultValue={nameFromShop(shop)} /></label>
        <label className="sb-field">Your name<input name="ownerName" type="text" required maxLength={80} autoComplete="name" /></label>
        <label className="sb-field">Your email<input name="email" type="email" required maxLength={200} autoComplete="email" /></label>
        <button type="submit" className="sb-btn">Make my account</button>
        <p className="sb-note">No sign-up code needed: Shopify already confirmed you run this store. We’ll email you a sign-in link, then connect the store. Every agent starts off duty. Already have an account? <a href="/login?next=%2Fshopify%2Fclaim">Sign in</a>.</p>
      </form>
    </main>
  );
}
