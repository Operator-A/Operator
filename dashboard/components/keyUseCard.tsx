// Settings › System's Key use list (vault hardening slice 2, decided 2026-12-21; docs/tenancy.md "Key use"), to the approved
// mockup: the last 7 days, one row per saved key, times opened, what opened it last and when. A table on desktop, a list on
// a phone. Counts and names only: no key or token is ever shown or kept here.
import { SHOW_DAYS, agoWords, byWords, connName } from "@/core/vault-use-rules";
import type { KeyUse } from "@/core/vault-uses";

export function KeyUseCard({ u, custom, missing }: { u: KeyUse | null; custom: Record<string, string>; missing: string }) {
  const rows = (u?.lines ?? []).map((l) => ({ key: l.conn, name: connName(l.conn, custom), uses: l.uses.toLocaleString("en-US"), by: byWords(l.by, l.run ? u!.names[l.run] ?? null : null), ago: agoWords(l.at, u!.now) }));
  return (
    <section className="card set-card pad ku" aria-labelledby="ku-h">
      <div className="ku-head"><h3 id="ku-h">Key use, last {SHOW_DAYS} days</h3><span className="ink2">Kept 30 days</span></div>
      {!u ? <span className="ink2 ku-foot">{missing}</span>
        : !rows.length ? <span className="ink2 ku-foot">No saved key was opened in the last {SHOW_DAYS} days.</span>
        : <>
          <div className="ku-wide">
            <table>
              <thead><tr><th>Saved key</th><th className="n">Opened</th><th>Last used by</th><th className="n">When</th></tr></thead>
              <tbody>{rows.map((r) => <tr key={r.key}><td className="b">{r.name}</td><td className="n">{r.uses}</td><td>{r.by}</td><td className="n ink2">{r.ago}</td></tr>)}</tbody>
            </table>
          </div>
          <div className="ku-list">{rows.map((r) => (
            <div key={r.key} className="ku-row"><span className="ku-main"><b>{r.name}</b><span className="ink2">{r.by} · {r.ago.charAt(0).toLowerCase() + r.ago.slice(1)}</span></span><b>{r.uses}</b></div>
          ))}</div>
        </>}
      <span className="ink2 ku-foot">Counted by the hour. No key or token is ever shown or kept here.</span>
    </section>
  );
}
