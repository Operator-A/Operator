"use client";
// Connect Shopify (one-click Shopify connect, slice A, docs/shopify-connect.md): the store, a Dev Dashboard
// app's client id and its secret, pasted together and checked with Shopify before anything is kept
// (dashboard/setupActions.ts setupShopifyConnect). Used on setup's tools step and on Connections. The one-click
// button for OPERATOR's own Shopify app shows only once that app is approved (`oneClick`).
import { useState, useTransition } from "react";
import type { ActionResult } from "@/dashboard/actions";
import { Toast } from "./client";

const field = { display: "flex", flexDirection: "column", gap: 4, flex: "1 1 200px", minWidth: 0, fontSize: 12.5, fontWeight: 600 } as const;
const input = { background: "var(--card)", border: "1px solid var(--bd)", fontSize: 14 } as const;

export function ShopifyConnectForm({ store, clientId, save, oneClick = false, replace = false }: {
  store: string; clientId: string; save: (store: string, clientId: string, secret: string) => Promise<ActionResult>; oneClick?: boolean; replace?: boolean;
}) {
  const [f, setF] = useState({ store, clientId, secret: "" });
  const [t, setT] = useState<ActionResult | null>(null);
  const [busy, start] = useTransition();
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement>) => setF({ ...f, [k]: e.target.value });
  return (
    <form className="stack" style={{ gap: 10 }} aria-label="Connect Shopify"
      onSubmit={(e) => { e.preventDefault(); start(async () => { const r = await save(f.store, f.clientId, f.secret); setT(r); if (r.ok) setF((x) => ({ ...x, secret: "" })); }); }}>
      {oneClick && !replace && (
        <span className="row wrap" style={{ gap: 8, alignItems: "center" }}>
          <a className="btn dark sm" href="/shopify/install">Connect with Shopify</a>
          <span className="muted" style={{ fontSize: 12 }}>Opens Shopify’s own permission page. Or paste an app’s keys below.</span>
        </span>
      )}
      <div className="row wrap" style={{ gap: 8, alignItems: "flex-end" }}>
        <label style={field} className="muted">Store address
          <input className="input" style={input} maxLength={120} autoComplete="off" spellCheck={false} value={f.store} onChange={set("store")} placeholder="your-store.myshopify.com" />
        </label>
        <label style={field} className="muted">Client ID
          <input className="input" style={input} maxLength={80} autoComplete="off" spellCheck={false} value={f.clientId} onChange={set("clientId")} placeholder="From the app’s Settings" />
        </label>
        <label style={field} className="muted">Secret
          <input className="input" style={input} type="password" maxLength={300} autoComplete="off" spellCheck={false} value={f.secret} onChange={set("secret")} placeholder="shpss_…" />
        </label>
      </div>
      <button className={`btn ${replace ? "outline" : "dark"} sm`} style={{ alignSelf: "flex-start" }} disabled={busy || !f.store.trim() || !f.secret.trim()}>
        {busy ? "Checking with Shopify…" : replace ? "Replace keys" : "Connect"}
      </button>
      <span className="sub">Checked with Shopify before it’s kept: the store must match and the app can’t do more than OPERATOR asks for. An older app’s shpat_ token works in the Secret box on its own.</span>
      <Toast t={t} onDone={() => setT(null)} />
    </form>
  );
}
