// The Key vault card on Settings › System (vault hardening slice 1, decided 2026-12-21; docs/tenancy.md "The key service"):
// who locks this business's key, the key service or a Vercel setting, and what to do about it. Never shows a key.
// Under it (slice 3): when this business's key was made, how many values it locks, and the owner's Change key.
import { Icon } from "@/dashboard/components/Icon";
import { ActionButton } from "@/dashboard/components/client";
import { vaultChangeKey } from "@/dashboard/connectionActions";
import { VAULT_MISSING } from "@/integrations/mcp";
import { vaultWords, type VaultLock, type VaultTone } from "@/core/kms-rules";
import { changedTodayLine, keyProgress, keyRowWords, type KeyInfo } from "@/core/key-change-rules";

const PILL: Record<VaultTone, React.CSSProperties> = {
  good: { background: "var(--mint-soft)", color: "var(--mint-ink)" },
  warn: { background: "var(--yel-soft)", color: "var(--yel-ink)" },
  bad: { background: "var(--red-soft)", color: "var(--red-ink)" },
};

export function VaultCard({ v, k, owner, tz }: { v: VaultLock | null; k: (KeyInfo & { now: number }) | null; owner: boolean; tz: string }) {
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
      {k && !k.changing && (
        <div className="vk-row rule vk-key">
          <span className="vk-main"><b>This business’s key</b><span className="ink2">{keyRowWords(k, k.now, tz)}</span></span>
          {owner && (
            <ActionButton action={vaultChangeKey} className="btn outline vk-btn" busyLabel="Changing…" confirm={{
              title: "Change this business’s key?",
              body: `OPERATOR makes a new key and locks all ${k.total} saved key${k.total === 1 ? "" : "s"} and sign-ins again with it. Jobs keep running while it works. The old key is destroyed at the end.`,
              note: "Your connections stay signed in. Nothing is sent anywhere.",
              confirmLabel: "Change key", kind: "dark",
            }}>Change key</ActionButton>
          )}
        </div>
      )}
      {k?.changing && <KeyChanging k={k} />}
      {k && changedTodayLine(k, k.now, tz) && (
        <div className="vk-note vk-done"><Icon name="check" size={16} /><span>{changedTodayLine(k, k.now, tz)}</span></div>
      )}
      {v.oldEnvStillSet && (
        <div className="vk-note"><Icon name="circle-alert" size={16} /><span>MCP_SECRET_KEY now only seals sign-in pages. Give it a new value once in Vercel, then this note goes away.</span></div>
      )}
    </section>
  );
}

/** While a key change runs: how many values are locked with the new key so far. */
function KeyChanging({ k }: { k: KeyInfo }) {
  const p = keyProgress(k);
  return (
    <div className="vk-row rule vk-run" aria-labelledby="vk-p">
      <b id="vk-p" className="vk-run-t">Changing the key…</b>
      <div className="vk-bar" role="progressbar" aria-valuemin={0} aria-valuemax={p.of} aria-valuenow={p.done} aria-label="Saved keys locked again"><div style={{ width: `${p.pct}%` }} /></div>
      <span className="vk-run-n"><b>{p.done} of {p.of}</b> locked with the new key</span>
      <span className="ink2 vk-run-s">You can leave this page. If it stops halfway, it finishes on its own within the hour, and every key still opens meanwhile.</span>
    </div>
  );
}
