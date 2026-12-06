// Connect Shopify on Your tools (docs/setup.md, task-first onboarding slice 3; its tile's panel since 2026-12-06): the steps, what
// the key may carry, and the Dev Dashboard form (ShopifyConnect.tsx, one-click connect slice A): store, Client ID and
// Secret together. Server-drawn; the form is a client part.
import type { ShopifyFormView, TileView } from "@/dashboard/toolsStep";
import { setupShopifyConnect } from "@/dashboard/setupActions";
import { ShopifyConnectForm } from "./ShopifyConnect";

export function WelcomeShopify({ t, shopify }: { t: TileView; shopify: ShopifyFormView }) {
  return (
    <div className="stack" style={{ gap: 12 }} aria-label="Connect Shopify, step by step">
      {t.state === "paused" && <span className="soft-box" style={{ fontSize: 13 }}>Paused: {t.problem ?? "the key stopped working"}. Follow the steps again to reconnect.</span>}
      <ol className="stack" style={{ margin: 0, paddingLeft: 20, gap: 6, fontSize: 14, lineHeight: 1.5 }}>
        {t.tile.steps.map((s, i) => <li key={i}>{s.split("**").map((p, j) => (j % 2 ? <b key={j}>{p}</b> : p))}</li>)}
      </ol>
      {t.permissions.length > 0 && (
        <div className="stack" style={{ gap: 4 }}>
          <span className="muted" style={{ fontSize: 12.5, fontWeight: 600 }}>What it asks for, and why</span>
          <ul style={{ margin: 0, paddingLeft: 18, fontSize: 13, lineHeight: 1.5 }} className="ink2">
            {t.permissions.map((p) => <li key={p.scope}>{p.words}.</li>)}
          </ul>
        </div>
      )}
      <ShopifyConnectForm store={shopify.store} clientId={shopify.clientId} oneClick={shopify.oneClick} save={setupShopifyConnect} />
    </div>
  );
}
