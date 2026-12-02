// Copyright Operator Enterprises and Technologies, LLC. Licensed under ee/LICENSE, not the AGPL-3.0.
// Shopify Billing's screens (one-click Shopify connect slice 5b, docs/shopify-connect.md, decided 2026-12-02), ported from
// the approved mockup in the onboarding look (.sb- in app/globals.css): making the account from a Shopify install with no
// sign-up code, the one step left after the store connects, and Settings > Billing for a business billed through Shopify.
// Every button is a form to an owner-only server action (ee/billing-actions.ts) that checks the role first.
import "server-only";
import { orgTz } from "@/core/tz";
import { settings } from "@/core/settings";
import { requireSession } from "@/dashboard/data";
import { addCard, approveShopifyPlan, buyCredits } from "./billing-actions";
import { signUpFromShopify } from "./signup-actions";
import { shopifyCard } from "./shopify-billing";
import { PLAN } from "./plan-rules";
import { PACKS_USD, creditWords, usdWords } from "./credit-rules";
import { SEAT_CAP_USD, adminBillingUrl, nameFromShop, peopleWords, trialDaysLeft, type CardState } from "./shopify-billing-rules";
import type { Billing } from "@/core/cost-rules";

type Query = Readonly<Record<string, string | undefined>>;
const DAY = 86_400_000;

function Bag({ size = 16 }: { size?: number }) {
  return <svg className="bag" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M6 7h12l-1 13H7L6 7z" /><path d="M9 7a3 3 0 0 1 6 0" /></svg>;
}
function Out() {
  return <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5" /></svg>;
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
          <p className="sb-lede">{PLAN.trialDays} days free. After that, ${PLAN.baseUsd} a month with you included, plus ${PLAN.seatUsd} for each teammate, on your Shopify bill.</p>
        </div>
        {query.problem && <p className="sb-problem" role="alert">{query.problem.slice(0, 200)}</p>}
        <label className="sb-field">Your business’s name<input name="business" type="text" required maxLength={120} autoComplete="organization" defaultValue={nameFromShop(shop)} /></label>
        <label className="sb-field">Your name<input name="ownerName" type="text" required maxLength={80} autoComplete="name" /></label>
        <label className="sb-field">Your email<input name="email" type="email" required maxLength={200} autoComplete="email" /></label>
        <button type="submit" className="sb-btn">Start my free trial</button>
        <p className="sb-note">No sign-up code needed: Shopify already confirmed you run this store. We’ll email you a sign-in link, then connect the store. Every agent starts off duty. Already have an account? <a href="/login?next=%2Fshopify%2Fclaim">Sign in</a>.</p>
      </form>
    </main>
  );
}

/** /shopify/approve: the store is connected; start the trial in Shopify, or do it later (mockup screen 2). */
export async function ShopifyApprovePage({ query }: { query: Query }) {
  const [me, card, tz] = await Promise.all([requireSession(), shopifyCard(), orgTz()]);
  const owner = me.role === "owner";
  const days = card?.row.status === "trialing" ? trialDaysLeft(card.row.trial_ends_at, card.now) : 0;
  const until = card?.row.trial_ends_at ? new Date(card.row.trial_ends_at).toLocaleDateString("en-US", { timeZone: tz, month: "short", day: "numeric" }) : "";
  const waiting = card && (card.state === "pending" || card.state === "canceled");
  return (
    <main className="sb-page"><Light />
      <section className="sb-card">
        <span className="sb-chip mint" style={{ alignSelf: "flex-start" }}><Bag /> Store connected</span>
        <div className="sb-head">
          <h1>{!waiting ? "Your plan is running in Shopify" : days > 0 ? "One step left: start your free trial in Shopify" : "One step left: start your plan in Shopify"}</h1>
          <p className="sb-lede">{!waiting ? "Nothing more to do here." : "OPERATOR bills through your Shopify bill. Shopify asks you to approve the plan once."}</p>
        </div>
        {query.billing_problem && <p className="sb-problem" role="alert">{query.billing_problem.slice(0, 200)}</p>}
        {waiting && (
          <div className="sb-box sb-rows">
            {days > 0 && <div className="sb-row"><span>Free trial</span><span>{days} {days === 1 ? "day" : "days"}, until {until}</span></div>}
            <div className="sb-row"><span>{days > 0 ? "Then" : "Plan"}</span><span>${PLAN.baseUsd} a month with you</span></div>
            <div className="sb-row"><span>Each teammate</span><span>${PLAN.seatUsd} a month, up to ${SEAT_CAP_USD}</span></div>
          </div>
        )}
        {waiting && owner && <form action={approveShopifyPlan} style={{ display: "flex" }}><input type="hidden" name="from" value="approve" /><button type="submit" className="sb-btn">Approve in Shopify</button></form>}
        {waiting && !owner && <p className="sb-lede">Only the business’s owner can approve the plan.</p>}
        <a className="sb-later" href={waiting ? "/" : "/settings/billing"}>{waiting ? "Do this later, from Settings > Billing" : "Open Settings > Billing"}</a>
        {waiting && <p className="sb-note">Next you’ll see Shopify’s own page with the plan and price. Approving charges nothing today. Every agent starts off duty.</p>}
      </section>
    </main>
  );
}

/** Settings > Billing for a business billed through Shopify (mockup screens 3 to 6). BillingCard loads the rest and hands it here. */
export async function ShopifyBillingSection({ state, row, now, people, owner, query, credits }: {
  state: CardState; now: number; row: { status: string; trial_ends_at: string | null; current_period_end: string | null; past_due_since: string | null };
  people: number; owner: boolean; query: Query;
  credits: { billing: Billing; balance: number; rows: { kind: string; amount_usd: number; created_at: string }[]; problem: string | null };
}) {
  const [tz, s] = await Promise.all([orgTz(), settings()]);
  const shop = s.shopifyDomain;
  const day = (at: string | null) => (at ? new Date(at).toLocaleDateString("en-US", { timeZone: tz, month: "short", day: "numeric" }) : "soon");
  const left = trialDaysLeft(row.trial_ends_at, now);
  const leftWords = `${left} ${left === 1 ? "day" : "days"} left`;
  const manage = adminBillingUrl(shop);
  const graceEnd = row.past_due_since ? new Date(Date.parse(row.past_due_since) + PLAN.graceDays * DAY).toISOString() : null;
  const chip = { pending: ["amber", "Not approved yet"], trial: ["mint", "Free trial"], active: ["mint", "Active"], frozen: ["red", "Paused by Shopify"], canceled: ["red", "Canceled"] }[state];
  const billedRow = <div className="sb-row"><span>Billed through</span><span><Bag />Shopify{shop ? `, ${shop}` : ""}</span></div>;
  const approve = (label: string) => owner && <form action={approveShopifyPlan}><button type="submit" className="sb-btn">{label}</button></form>;
  const manageLink = manage && <a className="sb-btn2" href={manage} target="_blank" rel="noopener noreferrer">Manage in Shopify admin <Out /></a>;
  return (
    <div className="sb-section"><Light />
      {query.billing === "shopify" && <p className="sb-ok">Thanks, Shopify has the plan. It can take a minute to show here.</p>}
      {query.billing === "shopify_waiting" && <p className="sb-problem">Shopify hasn’t approved the plan yet. If you just approved it, this updates in a minute.</p>}
      {query.billing_problem && <p className="sb-problem" role="alert">{query.billing_problem.slice(0, 200)}</p>}
      {state === "pending" ? (
        <section className="sb-card warn">
          <div className="sb-top"><h2>Approve the plan in Shopify</h2><span className={`sb-chip ${chip[0]}`}>{chip[1]}</span></div>
          <p className="sb-lede">{left > 0
            ? `Your trial is running, with ${leftWords}. Approve the plan in Shopify before ${day(row.trial_ends_at)} so runs keep going after the trial. Nothing is charged until then.`
            : "Your trial is over, so runs are paused. Approve the plan in Shopify to pick up where you left off. Nothing is deleted."}</p>
          <div className="sb-rows">
            {billedRow}
            <div className="sb-row"><span>Plan</span><span>${PLAN.baseUsd} a month with you, plus ${PLAN.seatUsd} for each teammate</span></div>
          </div>
          <div className="sb-btns">{approve("Approve the plan in Shopify")}</div>
          <p className="sb-note">Only the owner sees this button. Shopify shows the plan, the price and the trial, then sends you back here.</p>
        </section>
      ) : state === "canceled" ? (
        <section className="sb-card bad">
          <div className="sb-top"><h2>Your plan</h2><span className={`sb-chip ${chip[0]}`}>{chip[1]}</span></div>
          <p className="sb-lede">Shopify canceled the plan{shop ? ` for ${shop}` : ""}, usually because OPERATOR was uninstalled, so runs are paused. Nothing is deleted.</p>
          {owner && (
            <div className="sb-btns">
              <form action={addCard}><button type="submit" className="sb-btn">Add a card</button></form>
              {shop && <a className="sb-btn2" href={`/shopify/install?shop=${encodeURIComponent(shop)}`}>Reinstall from Shopify <Out /></a>}
            </div>
          )}
          <p className="sb-note">Add a card to pay through Stripe from now on: ${PLAN.baseUsd} a month with you, plus ${PLAN.seatUsd} for each teammate. Or reinstall OPERATOR on your store to pay on your Shopify bill again.</p>
        </section>
      ) : (
        <section className="sb-card">
          <div className="sb-top"><h2>Your plan</h2><span className={`sb-chip ${chip[0]}`}>{chip[1]}</span></div>
          {state === "frozen" && <p className="sb-problem">Shopify paused the plan because the store’s Shopify bill is unpaid. Settle it in Shopify admin before {day(graceEnd)} or runs pause.</p>}
          <div className="sb-rows">
            {billedRow}
            {state === "trial" && <div className="sb-row"><span>Trial ends</span><span>{day(row.trial_ends_at)}, {leftWords}</span></div>}
            <div className="sb-row"><span>People</span><span>{peopleWords(people)}</span></div>
            <div className="sb-row"><span>{state === "trial" ? "First bill" : "Next bill"}</span><span>{day(state === "trial" ? row.trial_ends_at : row.current_period_end)}, on your Shopify bill</span></div>
          </div>
          <div className="sb-btns">{manageLink}</div>
          <p className="sb-note">Seats follow People. Adding someone adds ${PLAN.seatUsd} to the next bill, up to ${SEAT_CAP_USD} a month for extra people.</p>
        </section>
      )}
      <section className={state === "pending" ? "sb-card dim" : "sb-card"}>
        <h2>Credits for hosted Claude</h2>
        {state === "pending" ? <p className="sb-lede">Packs open once the plan is approved.</p>
          : state === "canceled" ? <p className="sb-lede">{credits.problem ?? `${usdWords(credits.balance)} left. These stay yours. Buy more once a plan is running again.`}</p>
          : <>
              <p className="sb-lede">{credits.problem ?? `${creditWords({ billing: credits.billing, balance: credits.balance })} A pack is a one-time charge on your Shopify bill.`}</p>
              {query.credits === "added" && <p className="sb-ok">Thanks, your credits are on the way. They can take a minute to show here.</p>}
              {owner && <div className="sb-btns sb-packs">{PACKS_USD.map((p) => (
                <form key={p} action={buyCredits}><input type="hidden" name="pack" value={p} /><button type="submit" className="sb-btn2">Buy ${p}</button></form>
              ))}</div>}
              <p className="sb-note">Shopify asks you to approve each pack, then sends you back here.</p>
            </>}
        {credits.rows.map((r, i) => (
          <div key={i} className="sb-ledger">
            <span>{r.kind === "pack" ? "Credits bought" : "A run"} <span>· {day(r.created_at)}</span></span>
            <span>{r.amount_usd > 0 ? "+" : ""}{usdWords(r.amount_usd)}</span>
          </div>
        ))}
      </section>
    </div>
  );
}
