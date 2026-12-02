import { NextResponse } from "next/server";
import { orgForShop } from "@/core/db";
import { enqueue, kick } from "@/core/jobs";
import { withOrg } from "@/core/tenancy";
import { MAX_BODY } from "@/core/event-rules";
import { isBillingEvent, privacyDedupe, readWebhook } from "@/core/shopify-webhook-rules";
import { shopifyBillingEvent } from "@/core/extensions";
import { shopifyAppUninstalled, shopifyWebhookSigned } from "@/integrations/mcp";

export const maxDuration = 30;

// OPERATOR's Shopify app webhooks (one-click Shopify connect, slice 2, docs/shopify-connect.md): one address for every
// store that installed the app, set on the app's version in the Dev Dashboard (webhooks and the compliance URL).
// Shopify signs the raw body with the app's secret; a bad signature is a 401 and nothing is kept or read. A good one
// names a store; org_for_shop() says which business has it connected through the app (an org id only), and the work
// runs as that business through withOrg. A store no business has, or a topic we don't act on, is a 200 that does
// nothing. app/uninstalled pauses the connection at once; the three privacy requests become jobs (core/shopify-privacy.ts).
// The two billing topics (slice 5a) go to the paid layer's Shopify Billing as that business, which reads the install
// back from Shopify before it writes anything; the open edition bills nobody.
export async function POST(req: Request) {
  const length = Number(req.headers.get("content-length") ?? 0);
  if (length > MAX_BODY) return NextResponse.json({ error: "Too large" }, { status: 413 });
  const raw = await req.text();
  if (raw.length > MAX_BODY) return NextResponse.json({ error: "Too large" }, { status: 413 });
  if (!shopifyWebhookSigned(raw, req.headers.get("x-shopify-hmac-sha256"))) return NextResponse.json({ error: "Bad signature" }, { status: 401 });
  let body: unknown;
  try { body = JSON.parse(raw); } catch { return NextResponse.json({ received: true, ignored: "not JSON" }); }
  const w = readWebhook(req.headers.get("x-shopify-topic"), req.headers.get("x-shopify-shop-domain"), body);
  if (!w) return NextResponse.json({ received: true, ignored: "not a topic OPERATOR acts on" });
  let org: string | null;
  // a database hiccup answers 500, and Shopify sends the webhook again later
  try { org = await orgForShop(w.shop); }
  catch (e) { console.error("[shopify webhooks] org", e instanceof Error ? e.message : e); return NextResponse.json({ error: "Can't look it up now" }, { status: 500 }); }
  if (!org) return NextResponse.json({ received: true, ignored: "no business has this store connected" });
  const origin = new URL(req.url).origin;
  const webhookId = req.headers.get("x-shopify-webhook-id") ?? "";
  return withOrg(org, async () => {
    try {
      if (w.topic === "app/uninstalled") return NextResponse.json({ received: true, paused: await shopifyAppUninstalled(w.shop) });
      if (isBillingEvent(w)) return NextResponse.json({ received: true, billing: await shopifyBillingEvent(w) });
      const id = await enqueue("shopify_privacy", { ...w }, privacyDedupe(webhookId, w));
      if (id) await kick(origin, id);
      return NextResponse.json({ received: true, queued: !!id });
    } catch (e) {
      console.error("[shopify webhooks]", e instanceof Error ? e.message : e);
      return NextResponse.json({ error: "Not kept" }, { status: 500 });
    }
  });
}
