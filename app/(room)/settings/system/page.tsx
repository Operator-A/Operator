// Settings > System (connections at a glance slice 5, decided 2026-12-05): what OPERATOR itself runs on, OPERATOR's
// database and the key vault, moved here from the bottom of Connections. Read only: both are set in the host's settings.
// The vault is its own card (vault hardening slice 1, decided 2026-12-21): who locks this business's key; under it the
// Key use list (slice 2): which saved key was opened, how often and by what, read in the same round. The vault card
// also shows this business's key and the owner's Change key (slice 3).
import { getHealth, requireSession } from "@/dashboard/data";
import { BEHIND_THE_SCENES } from "@/dashboard/connections";
import { Icon } from "@/dashboard/components/Icon";
import { SectionHead } from "@/dashboard/components/settingsHead";
import { VaultCard } from "@/dashboard/components/vaultCard";
import { KeyUseCard } from "@/dashboard/components/keyUseCard";
import { listCustomServers, vaultKeyInfo, vaultLock } from "@/integrations/mcp";
import { atLeast } from "@/core/roles";
import { orgTz } from "@/core/tz";
import { VAULT_USES_MISSING, keyUse } from "@/core/vault-uses";

export default async function System() {
  const [h, lock, key, uses, custom, me, tz] = await Promise.all([getHealth(), vaultLock(), vaultKeyInfo(), keyUse().catch(() => null), listCustomServers().catch(() => []), requireSession(), orgTz()]);
  const rows = BEHIND_THE_SCENES.filter((b) => b.key !== "vault");
  return (
    <>
      <SectionHead title="System" sub="What OPERATOR itself runs on. Set in the host’s settings, not here." />
      <VaultCard v={lock} k={key} owner={atLeast(me.role, "owner")} tz={tz} />
      <KeyUseCard u={uses} custom={Object.fromEntries(custom.map((c) => [c.id, c.name]))} missing={VAULT_USES_MISSING} />
      <div className="card set-card pad">
        {rows.map((b, i) => (
          <div key={b.key} className={"row" + (i ? " rule" : "")} style={{ gap: 12, padding: "10px 0", alignItems: "flex-start" }}>
            <Icon name={b.icon} size={16} style={{ marginTop: 2, flex: "none" }} />
            <span style={{ flex: 1, display: "flex", flexDirection: "column", gap: 2 }}><span style={{ fontSize: 14, fontWeight: 600 }}>{b.name}</span><span className="ink2" style={{ fontSize: 12.5 }}>{h[b.key] ? b.about : b.setup}</span></span>
            <span className="pill sm" style={{ background: h[b.key] ? "var(--mint-soft)" : "var(--red-soft)", color: h[b.key] ? "var(--mint-ink)" : "var(--red-ink)" }}>{h[b.key] ? "Set up" : "Not set up"}</span>
          </div>
        ))}
      </div>
    </>
  );
}
