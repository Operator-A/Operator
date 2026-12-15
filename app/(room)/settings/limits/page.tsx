// Settings > Limits (docs/settings.md): the business-wide money and email caps, and the addresses no job step emails.
// Every one is enforced in code by the gateway. The vendors card left with nothing to pay them (decided 2026-12-15).
import { setCap, suppressEmail } from "@/dashboard/actions";
import { getSuppressions } from "@/dashboard/data";
import { capLines } from "@/dashboard/guardrails";
import { controlsOn } from "@/dashboard/session";
import { CapForm, SuppressForm } from "@/dashboard/components/settingsForms";
import { SectionHead } from "@/dashboard/components/settingsHead";
import { orgTz } from "@/core/tz";

const line = (k: React.ReactNode, v: React.ReactNode, first?: boolean) => (
  <div className={"set-row" + (first ? "" : " rule")}><span className="set-row-k">{k}</span>{v}</div>
);

export default async function Limits() {
  const [caps, suppressed, tz] = await Promise.all([capLines(), getSuppressions(), orgTz()]);
  const controls = controlsOn();
  return (
    <>
      <SectionHead title="Limits" sub="What every job step may spend and send, and who it never emails. Enforced in code by the gateway." />
      <div className="card set-card pad" id="caps" style={{ gap: 0 }}>
        <span className="card-t">Money and email caps</span>
        <span className="sub" style={{ paddingBottom: 6 }}>Lowering a cap applies right away. Raising needs a confirm{controls ? "" : ", and real runs switched on for this OPERATOR"}, and stops at the limit in code. Trust levels aren’t editable here.</span>
        {caps.problem && <span className="sub">{/policy_log|relation/.test(caps.problem) ? "The caps migration (20261112230000_caps_and_vendors.sql) isn’t applied yet." : caps.problem}</span>}
        {caps.caps?.map((c) => <CapForm key={`${c.key}:${c.value}`} c={c} controls={controls} save={setCap} />)}
        {caps.log.length > 0 && (
          <details style={{ paddingTop: 10 }}>
            <summary className="sub">Recent changes</summary>
            {caps.log.map((l, i) => <div key={i} className="sub" style={{ padding: "4px 0" }}>{l.key}: {l.from ?? "default"} to {l.to} · {l.by} · {new Date(l.at).toLocaleString("en-US", { timeZone: tz, month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })}</div>)}
          </details>
        )}
      </div>

      <div className="card set-card pad" id="no-email">
        <span className="card-t">Addresses that get no email</span>
        <span className="sub">An unsubscribe or a “stop” reply lands here, and no job step emails that address again. You can add one too.</span>
        {suppressed == null ? <span className="sub">The caps migration (20261112230000_caps_and_vendors.sql) isn’t applied yet.</span> : (
          <>
            {suppressed.length ? <div>{suppressed.map((x, i) => <div key={x.email}>{line(<><span style={{ overflowWrap: "anywhere" }}>{x.email}</span><span className="muted set-hint">{x.reason ?? ""}</span></>, <span className="sub">{x.source}</span>, i === 0)}</div>)}</div> : <span className="sub">None yet.</span>}
            <SuppressForm suppress={suppressEmail} />
          </>
        )}
      </div>
    </>
  );
}
