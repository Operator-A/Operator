import "server-only";
// Shopify's three privacy requests (one-click Shopify connect, slice 2, docs/shopify-connect.md), each a job worked
// as the business the store belongs to (/api/jobs). The ids come from Shopify's signed webhook, read by
// core/shopify-webhook-rules.ts; nothing here picks a recipient: the owner is told through integrations/email.ts.
//   customers/data_request: counts of the business's records that mention the customer or their orders, emailed to the owner.
//   customers/redact: those ids replaced by "[redacted]" in the business's cards, actions, runs and Shopify events.
//   shop/redact (two days after an uninstall): the connection row, the store on Settings and its live events are erased.
import { db, shopifyRedact } from "@/core/db";
import { settings, saveSettingsFields } from "@/core/settings";
import { emailOwner, hasEmail } from "@/integrations/email";
import { shopifyAppForget } from "@/integrations/mcp";
import { TABLE_WORDS, dataRequestText, type Privacy } from "@/core/shopify-webhook-rules";

const counts = (found: { tbl: string; n: number }[]) => found.filter((f) => f.n > 0).map((f) => `${f.n} ${TABLE_WORDS[f.tbl] ?? f.tbl}`).join(", ") || "nothing";

export async function runPrivacy(p: Privacy): Promise<{ ok: boolean; text: string }> {
  if (p.topic === "shop/redact") {
    const forgot = await shopifyAppForget(p.shop);
    const { error } = await db().from("inbound_events").delete().eq("source", "shopify");
    if (error) throw new Error(error.message);
    const s = await settings();
    if (s.shopifyDomain === p.shop) {
      const r = await saveSettingsFields({ shopifyDomain: "", shopifyClientId: "" }, ["shopifyDomain", "shopifyClientId"], () => 120);
      if ("problem" in r) throw new Error(r.problem);
    }
    return { ok: true, text: `Erased ${p.shop}: ${forgot ? "the connection, " : ""}its live events and the store on Settings.` };
  }
  const ids = [p.customer, ...p.orders];
  if (p.topic === "customers/redact") {
    const found = await shopifyRedact(ids, true);
    return { ok: true, text: `Redacted a customer of ${p.shop} and ${p.orders.length} of their orders: ${counts(found)}.` };
  }
  const found = await shopifyRedact(ids, false);
  if (!(await hasEmail())) return { ok: false, text: `A customer of ${p.shop} asked for their data (${counts(found)}), but this business has no owner email to tell. Set one on Settings.` };
  const m = dataRequestText(p, found);
  await emailOwner(m.subject, `<pre style="font:14px/1.5 -apple-system,sans-serif;white-space:pre-wrap">${m.text.replace(/[&<>]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;" })[c]!)}</pre>`, m.text);
  return { ok: true, text: `Told the owner what mentions a customer of ${p.shop}: ${counts(found)}.` };
}
