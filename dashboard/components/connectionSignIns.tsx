// A connection's Sign-ins tab (docs/connections.md, connections at a glance slice 1): each sign-in's controls,
// Connect, a new key, Disconnect, and what its kind adds (the account it reached, Klaviyo's counted list, the
// Analytics property, Meta's ad accounts and cost targets, the setup check), with its log. The long prose each
// sign-in kind had is gone (decided 2026-12-05: no walls of text); what each tool does is on the Tools tab.
import { ActionButton, KeyForm, OnOffSwitch, TargetForm } from "@/dashboard/components/client";
import { metaTargets } from "@/core/meta-targets";
import { RESULT_KINDS, RESULT_LABEL, type AccountRow } from "@/core/meta-rules";
import { shopifyAppShown } from "@/integrations/mcp";
import { settings } from "@/core/settings";
import { ShopifyConnectForm } from "@/dashboard/components/ShopifyConnect";
import { setupShopifyConnect } from "@/dashboard/setupActions";
import type { ShopifyFormView } from "@/dashboard/toolsStep";
import { env } from "@/core/env";
import { MCP_SERVERS, type McpId } from "@/core/mcp-rules";
import { MCP_MISSING, githubView, mcpLog, metaAccountChoices, mcpStatus, vaultState, type GitHubView, type McpLogRow, type McpStatus, type VaultState } from "@/integrations/mcp";
import { installUrl, slugOk } from "@/core/github-rules";
import { SignInLog } from "@/dashboard/components/CustomServers";
import { GitHubDetail, VaultNote } from "@/dashboard/components/connectionParts";
import { Mark } from "@/dashboard/components/mark";
import { TILE_BY_ID } from "@/core/tools-step-rules";
import { markOfServer } from "@/core/connection-marks";
import { klaviyoLists } from "@/integrations/klaviyo";
import { mercuryOrgName } from "@/integrations/mercury";
import { ga4PickProperty, klaviyoPickList, metaSetAccount, metaSetTarget, mcpDisconnect, mcpSaveKey } from "@/dashboard/connectionActions";
import { ga4PropertyList } from "@/integrations/ga4";
import { when } from "@/dashboard/format";
import { emailState } from "@/integrations/email";
import { setupCheck, type SetupCheck } from "@/core/setup-check";
import { CHECKS, CHECK_OF_MCP, type CheckTile } from "@/core/setup-check-rules";
import { SetupCheckCard } from "@/dashboard/components/setupCheck";
import { atLeast, type Role } from "@/core/roles";
import type { CrewFloor } from "@/dashboard/data";
import type { Connection } from "@/dashboard/connections";

/** An MCP connection's state for its panel: signed in or not, and Klaviyo's lists to pick the counted one from. */
export interface McpView { status: McpStatus | null; lists: { id: string; name: string }[] | null; listsProblem: string | null; properties?: { id: string; name: string; account: string }[] | null; targets?: Record<string, number | null> | null; ads?: { accounts: AccountRow[]; picked: string[] } | null; log: McpLogRow[]; vault: VaultState | null; org?: string | null; orgProblem?: string | null; check?: { tile: CheckTile; initial: SetupCheck | null; owner: boolean; approver: boolean } | null; github?: GitHubView | null; shopify?: ShopifyFormView | null }


const KEY_HINT: Partial<Record<McpId, string>> = { mercury_files: "secret-token:mercury_…", klaviyo_drafts: "pk_…", stripe: "rk_live_…", stripe_drafts: "rk_live_…" };

export function McpPanel({ c: base, id, v, tz }: { c: Connection; id: McpId; v: McpView; tz: string }) {
  const s = v.status;
  if (!s) return <span className="soft-box" style={{ fontSize: 12.5, lineHeight: 1.45 }}>{MCP_MISSING}</span>;
  const srv = MCP_SERVERS[id];
  const c = { ...base, name: srv.name };
  // a Connect button (hosted servers and Google), or a pasted key; only hosted servers get the tool check
  const oauth = srv.auth !== "token";
  const hosted = srv.auth === "oauth";
  const google = srv.auth === "google";
  const intuit = srv.auth === "intuit";
  const square = srv.auth === "square";
  const meta = srv.auth === "meta";
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
      <VaultNote v={v.vault} />
      {hosted && s.connected && !s.paused && (
        <span className="muted" style={{ fontSize: 12.5 }}>
          {s.toolsCheckedAt ? `Tools checked ${when(s.toolsCheckedAt, tz)}. If one changes, ${c.name} pauses.` : "Tools not checked yet: the next call checks them first."}
        </span>
      )}
      {s.connected ? (
        <>
          {s.paused
            ? <span className="soft-box" style={{ fontSize: 12.5, lineHeight: 1.45 }}>Paused: {s.lastError ?? "the sign-in stopped working"}. Agents can’t reach {c.name} until you {oauth ? "sign in again" : "paste a new key"}.</span>
            : <span style={{ fontSize: 13 }}>{oauth ? "Signed in" : "Key locked in the vault"}{s.connectedAt ? ` ${when(s.connectedAt, tz)}` : ""}.{s.lastError ? ` Last problem: ${s.lastError}` : ""}</span>}
          {!oauth && (v.shopify
            ? <ShopifyConnectForm store={v.shopify.store} clientId={v.shopify.clientId} save={setupShopifyConnect} replace />
            : <KeyForm label={`New ${c.name} key`} save={mcpSaveKey.bind(null, id)} placeholder={KEY_HINT[id]} replace />)}
          <span className="row wrap" style={{ gap: 8 }}>
            {oauth && <a className="btn outline sm" href={`/connections/${id}/connect`}>Sign in again</a>}
            <ActionButton className="btn outline sm" action={mcpDisconnect.bind(null, id)} confirm={{ title: `Disconnect ${c.name}?`, body: meta ? `It is forgotten here. Meta has no way to cancel one sign-in without the other, so to remove OPERATOR from Facebook entirely open Facebook Settings, Business integrations.` : square ? `Square is asked to cancel the sign-in, and it is forgotten here. Square cancels every sign-in this business gave OPERATOR, so nothing of it stays.` : google ? `Google is asked to cancel the sign-in, and it is forgotten here. Google may cancel the business’s other Google sign-ins too (they use the same app); if one shows Paused, tap Sign in again there.` : oauth ? `${c.name} is asked to cancel the sign-in, and it is forgotten here. Agents that read it get an error until you connect again.` : `The key is forgotten here. Agents and reports that use ${c.name} get an error until you paste a key again.`, confirmLabel: "Disconnect", kind: "danger" }}>Disconnect</ActionButton>
          </span>
          {google && id !== "ga4" && !s.paused && (
            <span className="soft-box" style={{ fontSize: 12.5, lineHeight: 1.45 }}>
              {s.settings.mailbox ? <>Signed in as <b>{s.settings.mailbox}</b>. If that isn’t the business’s mailbox, tap Disconnect, then Connect again with the right Google account.</> : "Couldn’t read which mailbox this is."}
            </span>
          )}
          {intuit && !s.paused && (
            <span className="soft-box" style={{ fontSize: 12.5, lineHeight: 1.45 }}>
              {s.settings.company ? <>Signed in to <b>{s.settings.company}</b>. If that isn’t the business’s QuickBooks company, tap Disconnect, then Connect again and pick the right company on Intuit’s page.</> : "Couldn’t read which company this is."}
            </span>
          )}
          {square && !s.paused && (
            <span className="soft-box" style={{ fontSize: 12.5, lineHeight: 1.45 }}>
              {s.settings.business ? <>Signed in to <b>{s.settings.business}</b>. If that isn’t the business’s Square account, tap Disconnect, then Connect again with the right Square account.</> : "Couldn’t read which business this is."}
            </span>
          )}
          {id === "mercury" && !s.paused && (
            <span className="soft-box" style={{ fontSize: 12.5, lineHeight: 1.45 }}>
              {v.org ? <>Signed in to <b>{v.org}</b>. If that isn’t the business’s Mercury org, tap Disconnect, then Connect again and pick the business on Mercury’s page.</> : `Couldn’t read which organization this is${v.orgProblem ? `: ${v.orgProblem}` : ""}.`}
            </span>
          )}
          {id === "meta" && !s.paused && (
            <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
              <span style={{ display: "flex", flexDirection: "column", gap: 2 }}><span style={{ fontSize: 15, fontWeight: 700 }}>Ad accounts agents may use</span><span className="muted" style={{ fontSize: 12.5 }}>These are the accounts your Facebook sign-in can see. Agents read, check and pause ads only in the ones turned on, for both sign-ins. Others stay out of reach.</span></span>
              {v.listsProblem && <span className="soft-box" style={{ fontSize: 12.5 }}>Couldn’t read the ad accounts: {v.listsProblem}</span>}
              {v.ads && !v.ads.accounts.some((a) => v.ads!.picked.includes(a.id)) && <span style={{ fontSize: 12.5, lineHeight: 1.45, padding: "10px 12px", borderRadius: 12, background: "var(--yel-soft)", color: "var(--yel-ink)" }}>Pick the ad accounts agents may use. Until you do, agents can’t read any.</span>}
              {(v.ads?.accounts ?? []).map((a) => (
                <span key={a.id} className="row" style={{ gap: 12, padding: "10px 12px", borderRadius: 12, background: "var(--soft)" }}>
                  <span style={{ flex: 1, minWidth: 0, display: "flex", flexDirection: "column", gap: 2 }}><span style={{ fontSize: 13.5, fontWeight: 600 }}>{a.name || a.id}</span><span className="muted" style={{ fontSize: 12 }}>{a.id} · {a.currency} · spent {a.spent_all_time.toLocaleString("en-US")} all time</span></span>
                  {!a.active && <span className="pill sm" style={{ background: "var(--track)", color: "var(--ink2)" }}>Not active</span>}
                  <OnOffSwitch label={`${a.name || a.id}: agents may use it`} value={v.ads!.picked.includes(a.id)} act={metaSetAccount.bind(null, a.id)} />
                </span>
              ))}
              {v.ads && v.ads.accounts.length > 0 && <span className="muted" style={{ fontSize: 12 }}>{v.ads.accounts.filter((a) => v.ads!.picked.includes(a.id)).length} of {v.ads.accounts.length} turned on. Saved as you switch.</span>}
            </div>
          )}
          {id === "meta_pauses" && (
            <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
              <span style={{ display: "flex", flexDirection: "column", gap: 2 }}><span style={{ fontSize: 15, fontWeight: 700 }}>Your cost targets</span><span className="muted" style={{ fontSize: 12.5 }}>Pauses only ads in the accounts turned on under Ads (read). In the ad account’s currency. An agent may propose pausing a running ad only when its cost per result is over your target, or it spent more than the target with no result. Leave one blank and nothing is paused on it.</span></span>
              {RESULT_KINDS.map((k) => <TargetForm key={k} label={`Cost per ${RESULT_LABEL[k]}`} current={v.targets?.[k] ?? null} save={metaSetTarget.bind(null, k)} />)}
            </div>
          )}
          {id === "ga4" && !s.paused && (
            <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
              <span style={{ display: "flex", flexDirection: "column", gap: 2 }}><span style={{ fontSize: 15, fontWeight: 700 }}>The property agents report on</span><span className="muted" style={{ fontSize: 12.5 }}>Every Analytics tool reads this one property. Agents can’t pick another.</span></span>
              {v.listsProblem && <span className="soft-box" style={{ fontSize: 12.5 }}>Couldn’t read the properties: {v.listsProblem}</span>}
              {(v.properties ?? []).map((p) => (
                <span key={p.id} className="row" style={{ gap: 10, padding: "8px 12px", borderRadius: 12, background: "var(--soft)" }}>
                  <span style={{ flex: 1, display: "flex", flexDirection: "column" }}><span style={{ fontSize: 13.5, fontWeight: 600 }}>{p.name || p.id}</span><span className="muted" style={{ fontSize: 12 }}>{p.account} · {p.id}</span></span>
                  {s.settings.propertyId === p.id
                    ? <span className="pill sm" style={{ background: "var(--mint-soft)", color: "var(--mint-ink)" }}>Reporting</span>
                    : <ActionButton className="btn outline sm" action={ga4PickProperty.bind(null, p.id)}>Use this one</ActionButton>}
                </span>
              ))}
            </div>
          )}
          {/* card 281/282: is this tool set up well for the business */}
          {v.check && <SetupCheckCard tile={v.check.tile} name={CHECKS[v.check.tile].name} mark={TILE_BY_ID[v.check.tile]?.mcp ? markOfServer(TILE_BY_ID[v.check.tile].mcp!) : null} initial={v.check.initial} owner={v.check.owner} approver={v.check.approver} auto={false} />}
          {id === "klaviyo" && (
            <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
              <span style={{ display: "flex", flexDirection: "column", gap: 2 }}><span style={{ fontSize: 15, fontWeight: 700 }}>The email list a goal counts</span><span className="muted" style={{ fontSize: 12.5 }}>Email list size counts the profiles on this list.</span></span>
              {v.listsProblem && <span className="soft-box" style={{ fontSize: 12.5 }}>Couldn’t read the lists: {v.listsProblem}</span>}
              {(v.lists ?? []).map((l) => (
                <span key={l.id} className="row" style={{ gap: 10, padding: "8px 12px", borderRadius: 12, background: "var(--soft)" }}>
                  <span style={{ flex: 1, fontSize: 13.5, fontWeight: 600 }}>{l.name || l.id}</span>
                  {s.settings.emailListId === l.id
                    ? <span className="pill sm" style={{ background: "var(--mint-soft)", color: "var(--mint-ink)" }}>Counted</span>
                    : <ActionButton className="btn outline sm" action={klaviyoPickList.bind(null, l.id)}>Count this one</ActionButton>}
                </span>
              ))}
            </div>
          )}
        </>
      ) : oauth ? (
        <span className="row wrap" style={{ gap: 8, alignItems: "center" }}>
          <a className="btn dark sm" href={`/connections/${id}/connect`}>Connect {c.name}</a>
          <span className="muted" style={{ fontSize: 12 }}>Opens {google ? "Google" : c.name}’s own sign-in page. {srv.signInHint}</span>
        </span>
      ) : (
        <span style={{ display: "flex", flexDirection: "column", gap: 6 }}>
          {v.shopify
            ? <ShopifyConnectForm store={v.shopify.store} clientId={v.shopify.clientId} oneClick={v.shopify.oneClick} save={setupShopifyConnect} />
            : <KeyForm label={`${c.name} key`} save={mcpSaveKey.bind(null, id)} placeholder={KEY_HINT[id]} />}
          <span className="muted" style={{ fontSize: 12 }}>{srv.signInHint} {c.name} is asked whose key it is before it is kept.</span>
        </span>
      )}
      <SignInLog log={v.log} tz={tz} />
    </div>
  );
}


/** The detail of one built-in connection: its status, log and vault, then what its kind adds (lists, account, properties, setup check). */
export async function mcpViewOf(id: NonNullable<Connection["mcp"]>, role: Role): Promise<McpView> {
  const [status, log, vault] = await Promise.all([mcpStatus(id), mcpLog(id), vaultState()]);
  const live = !!status?.connected && !status.paused;
  const problem = (e: unknown) => (e instanceof Error ? e.message : String(e)).slice(0, 200);
  // card 281/282: the setup check of this tool (Analytics once a property is picked)
  const tile = CHECK_OF_MCP[id] ?? null;
  const checks = !!tile && live && (id !== "ga4" || !!status?.settings.propertyId);
  // what this kind of connection adds, all at once (card 302)
  const [lists, org, properties, initial, github, own, ads] = await Promise.all([
    live && id === "klaviyo" ? klaviyoLists().then((v) => ({ v, p: null }), (e) => ({ v: null, p: problem(e) })) : { v: null, p: null },
    live && id === "mercury" ? mercuryOrgName().then((v) => ({ v, p: null }), (e) => ({ v: null, p: problem(e) })) : { v: null, p: null },
    live && id === "ga4" ? ga4PropertyList().then((v) => ({ v, p: null }), (e) => ({ v: null, p: problem(e) })) : { v: null, p: null },
    checks ? setupCheck(tile!).catch(() => null) : null,
    status?.connected && id === "github" ? githubView().catch(() => null) : null,
    id === "shopify" ? settings() : null,
    live && id === "meta" ? metaAccountChoices().then((v) => ({ v, p: null }), (e) => ({ v: null, p: problem(e) })) : { v: null, p: null },
  ]);
  const check = checks ? { tile: tile!, initial, owner: atLeast(role, "owner"), approver: atLeast(role, "approver") } : null;
  return { status, lists: lists.v, listsProblem: lists.p ?? properties.p ?? ads.p, properties: properties.v, ads: ads.v, log, vault, org: org.v, orgProblem: org.p, check, github, shopify: own ? { store: own.shopifyDomain ?? "", clientId: own.shopifyClientId ?? "", oneClick: shopifyAppShown() } : null };
}


/** The Sign-ins tab: every sign-in of the connection, the reading one first, each with its own controls and log. */
export async function SignIns({ c, f, role, note }: { c: Connection; f: CrewFloor; role: Role; note: { ok: boolean; text: string } | null }) {
  const noteBox = note && <span className="soft-box" style={{ fontSize: 12.5, lineHeight: 1.45, background: note.ok ? "var(--mint-soft)" : "var(--red-soft)", color: note.ok ? "var(--mint-ink)" : "var(--red-ink)" }}>{note.text}</span>;
  if (c.id === "github" && c.mcp) {
    const v = await mcpViewOf(c.mcp, role);
    return <GitHubDetail c={c} f={f} v={v} note={note} change={slugOk(env.githubAppSlug) ? installUrl(env.githubAppSlug) : null} />;
  }
  // every sign-in's state at once (docs/speed.md): the reading one with what its kind adds, the rest with status and log
  const [main, more, line] = await Promise.all([
    c.mcp ? mcpViewOf(c.mcp, role) : null,
    Promise.all((c.mcpMore ?? []).map(async (id) => {
      const [status, log, targets] = await Promise.all([mcpStatus(id), mcpLog(id), id === "meta_pauses" ? metaTargets().catch(() => null) : null]);
      // the owner's cost targets sit with the sign-in that pauses, read here and by the gateway
      return { id, v: { status, lists: null, listsProblem: null, log, vault: null, targets } as McpView };
    })),
    c.id === "email" ? emailState() : null,
  ]);
  const missing = c.checks.filter((k) => !f.health[k.key]);
  const signIns = [...(c.mcp && main ? [{ id: c.mcp, v: main }] : []), ...more];
  return (
    <div className="cx-signins">
      {noteBox}
      {signIns.map((m) => (
        <section key={m.id} className="card" style={{ gap: 12 }}>
          <span className="row" style={{ gap: 10 }}><Mark m={markOfServer(m.id)!} size="m" /><span style={{ fontSize: 16, fontWeight: 700 }}>{MCP_SERVERS[m.id].name}</span></span>
          <McpPanel c={c} id={m.id} v={m.v} tz={f.tz} />
        </section>
      ))}
      {line && <span className="soft-box" style={{ fontSize: 12.5, lineHeight: 1.45, background: line.ok ? "var(--mint-soft)" : undefined, color: line.ok ? "var(--mint-ink)" : undefined }}>{line.text}</span>}
      {!c.mcp && !line && missing.map((k) => <span key={k.key} className="soft-box" style={{ fontSize: 12.5, lineHeight: 1.45 }}>{k.setup}</span>)}
      {!c.mcp && !line && !missing.length && <span className="muted" style={{ fontSize: 13 }}>Set up. Nothing to sign in to here.</span>}
    </div>
  );
}
