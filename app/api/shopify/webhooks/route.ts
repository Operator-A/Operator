import { NextResponse, after } from "next/server";
import { orgForShop } from "@/core/db";
import { enqueue, kick } from "@/core/jobs";
import { withOrg } from "@/core/tenancy";
import { MAX_BODY, SHOPIFY_EVENT_TOPICS, readEvent } from "@/core/event-rules";
import { keepEvent } from "@/core/events";
import { startJobsForEvent } from "@/dashboard/job-starts";
import { validShop } from "@/core/shopify-oauth-rules";
import { privacyDedupe, readWebhook } from "@/core/shopify-webhook-rules";
import { shopifyAppUninstalled, shopifyWebhookSigned } from "@/integrations/mcp";

export const maxDuration = 30;

// OPERATOR's Shopify app webhooks (one-click Shopify connect, slice 2, docs/shopify-connect.md): one address for every
// store that installed the app, set on the app's version in the Dev Dashboard (webhooks and the compliance URL).
// Shopify signs the raw body with the app's secret; a bad signature is a 401 and nothing is kept or read. A good one
// names a store; org_for_shop() says which business has it connected through the app (an org id only), and the work
// runs as that business through withOrg. A store no business has, or a topic we don't act on, is a 200 that does
// nothing. app/uninstalled pauses the connection at once; the three privacy requests become jobs (core/shopify-privacy.ts).
export async function POST(req: Request) {
  const length = Number(req.headers.get("content-length") ?? 0);
  if (length > MAX_BODY) return NextResponse.json({ error: "Too large" }, { status: 413 });
  const raw = await req.text();
  if (raw.length > MAX_BODY) return NextResponse.json({ error: "Too large" }, { status: 413 });
  if (!shopifyWebhookSigned(raw, req.headers.get("x-shopify-hmac-sha256"))) return NextResponse.json({ error: "Bad signature" }, { status: 401 });
  const topic = req.headers.get("x-shopify-topic");
  // job starts slice 3: an order or refund event from a store connected through the app starts that business's jobs, like
  // a pasted-secret hook (the same reader, the same log, the same starts); the store's business comes from org_for_shop
  if (typeof topic === "string" && (SHOPIFY_EVENT_TOPICS as readonly string[]).includes(topic)) return appEvent(req, raw, topic);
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
      const id = await enqueue("shopify_privacy", { ...w }, privacyDedupe(webhookId, w));
      if (id) await kick(origin, id);
      return NextResponse.json({ received: true, queued: !!id });
    } catch (e) {
      console.error("[shopify webhooks]", e instanceof Error ? e.message : e);
      return NextResponse.json({ error: "Not kept" }, { status: 500 });
    }
  });
}

/** An order or refund event through the app (job starts slice 3): kept as that business's event, answered, then its jobs start. */
async function appEvent(req: Request, raw: string, topic: string): Promise<Response> {
  const shop = (req.headers.get("x-shopify-shop-domain") ?? "").trim().toLowerCase();
  if (!validShop(shop)) return NextResponse.json({ received: true, ignored: "no store named" });
  let org: string | null;
  try { org = await orgForShop(shop); }
  catch (e) { console.error("[shopify webhooks] org", e instanceof Error ? e.message : e); return NextResponse.json({ error: "Can't look it up now" }, { status: 500 }); }
  if (!org) return NextResponse.json({ received: true, ignored: "no business has this store connected" });
  const headers = { "x-shopify-topic": topic, "x-shopify-event-id": req.headers.get("x-shopify-event-id"), "x-shopify-webhook-id": req.headers.get("x-shopify-webhook-id") };
  const read = readEvent("shopify", headers, raw);
  if ("ignore" in read) return NextResponse.json({ received: true, ignored: read.ignore });
  const origin = new URL(req.url).origin;
  const biz = org;
  return withOrg(biz, async () => {
    let id: string | null;
    try { id = await keepEvent("shopify", read.event.providerId, read.event.facts); }
    catch (e) { console.error("[shopify webhooks] keep", e instanceof Error ? e.message : e); return NextResponse.json({ error: "Not kept" }, { status: 500 }); }
    if (!id) return NextResponse.json({ received: true, duplicate: true });
    const kept = id;
    after(() => withOrg(biz, () => startJobsForEvent(origin, kept).catch((e) => console.error("[shopify webhooks] start", e instanceof Error ? e.message : e))));
    return NextResponse.json({ received: true });
  });
}
