// Connect Shopify on Welcome (docs/setup.md, task-first onboarding slice 3): the steps from the Shopify tile, what
// the key may carry, the store's address and then its key. Its own file so the Dev Dashboard form (ShopifyConnect.tsx) can replace
// these steps without touching the rest of /start. Server-drawn; the two forms are client parts.
import type { TileView } from "@/dashboard/toolsStep";
import { mcpSaveKey } from "@/dashboard/connectionActions";
import { setupShopifyStore } from "@/dashboard/setupActions";
import { KeyForm } from "./client";
import { StoreForm } from "./setup";

export function WelcomeShopify({ t, domain }: { t: TileView; domain: string }) {
  return (
    <div className="stack" style={{ gap: 12 }} aria-label="Connect Shopify, step by step">
      {t.state === "paused" && <span className="soft-box" style={{ fontSize: 13 }}>Paused: {t.problem ?? "the key stopped working"}. Follow the steps again to reconnect.</span>}
      <ol className="stack" style={{ margin: 0, paddingLeft: 20, gap: 6, fontSize: 14, lineHeight: 1.5 }}>
        {t.tile.steps.map((s, i) => <li key={i}>{s}</li>)}
      </ol>
      {t.permissions.length > 0 && (
        <div className="stack" style={{ gap: 4 }}>
          <span className="muted" style={{ fontSize: 12.5, fontWeight: 600 }}>What it asks for, and why</span>
          <ul style={{ margin: 0, paddingLeft: 18, fontSize: 13, lineHeight: 1.5 }} className="ink2">
            {t.permissions.map((p) => <li key={p.scope}>{p.words}.</li>)}
          </ul>
        </div>
      )}
      <StoreForm initial={domain} save={setupShopifyStore} />
      {domain ? <KeyForm label="Shopify key" save={mcpSaveKey.bind(null, "shopify")} placeholder="shpat_…" /> : <span className="sub">Save the store’s address first; the key is checked against it.</span>}
    </div>
  );
}
