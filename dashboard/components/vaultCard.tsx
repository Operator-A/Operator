// The Key vault card on Settings › System (vault hardening slice 1, decided 2026-12-21; docs/tenancy.md "The key service"):
// who locks this business's key, the key service or a Vercel setting, and what to do about it. Never shows a key.
import { Icon } from "@/dashboard/components/Icon";
import { VAULT_MISSING } from "@/integrations/mcp";
import { vaultWords, type VaultLock, type VaultTone } from "@/core/kms-rules";

const PILL: Record<VaultTone, React.CSSProperties> = {
  good: { background: "var(--mint-soft)", color: "var(--mint-ink)" },
  warn: { background: "var(--yel-soft)", color: "var(--yel-ink)" },
  bad: { background: "var(--red-soft)", color: "var(--red-ink)" },
};

export function VaultCard({ v }: { v: VaultLock | null }) {
  if (!v) return <section className="card set-card pad"><div className="vk-head"><Icon name="lock" size={17} /><h3 className="vk-t">Key vault</h3></div><span className="ink2" style={{ fontSize: 13 }}>The vault can’t be read right now.</span></section>;
  const w = vaultWords(v, VAULT_MISSING);
  return (
    <section className="card set-card pad vk" aria-labelledby="vk-h">
      <div className="vk-head">
        <Icon name="lock" size={17} />
        <h3 id="vk-h" className="vk-t">Key vault</h3>
        <span className="pill sm" style={PILL[w.tone]}>{w.pill}</span>
      </div>
      <div className="vk-row rule">
        <span className="vk-main"><b>{w.title}</b><span className="ink2">{w.about}</span></span>
        {v.kmsOn && v.region && <span className="vk-side ink2">AWS · {v.region}</span>}
      </div>
      {v.oldEnvStillSet && (
        <div className="vk-note"><Icon name="circle-alert" size={16} /><span>MCP_SECRET_KEY now only seals sign-in pages. Give it a new value once in Vercel, then this note goes away.</span></div>
      )}
    </section>
  );
}
