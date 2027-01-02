// A connection's Sign-ins tab (docs/connections.md, connections at a glance slice 3), to the approved mockup's Gmail
// Sign-ins board: one row per sign-in with its one job, its scopes and what they reach in plain words, its status,
// Connect or Sign in again, and Disconnect behind ···; then the settings a sign-in adds (the account it reached,
// Meta's ad accounts and cost targets, the Analytics property, Klaviyo's counted list, GitHub's repos, the setup
// check), How it's limited, and one folded History. One banner when the vault needs re-locking. GitHub uses the same
// shell. Server component: buttons are the shared client parts.
import { ActionButton, KeyForm, OnOffSwitch, PageLinkForm, TargetForm } from "@/dashboard/components/client";
import { defaultPageOf } from "@/core/job-report-rules";
import { metaTargets } from "@/core/meta-targets";
import { RESULT_KINDS, RESULT_LABEL, type AccountRow } from "@/core/meta-rules";
import { shopifyAppShown } from "@/integrations/mcp";
import { settings } from "@/core/settings";
import { ShopifyConnectForm } from "@/dashboard/components/ShopifyConnect";
import { setupShopifyConnect } from "@/dashboard/setupActions";
import type { ShopifyFormView } from "@/dashboard/toolsStep";
import { env } from "@/core/env";
import { MCP_SERVERS, offWhy, type McpId } from "@/core/mcp-rules";
import { MCP_MISSING, VAULT_MISSING, githubView, mcpLog, metaAccountChoices, mcpStatus, vaultState, type GitHubView, type McpLogRow, type McpStatus, type VaultState } from "@/integrations/mcp";
import { installUrl, slugOk } from "@/core/github-rules";
import { EVENT_LABEL } from "@/dashboard/components/CustomServers";
import { GitHubRepos, GITHUB_CONNECT } from "@/dashboard/components/connectionParts";
import { TILE_BY_ID } from "@/core/tools-step-rules";
import { markOfServer } from "@/core/connection-marks";
import { klaviyoLists } from "@/integrations/klaviyo";
import { mercuryOrgName } from "@/integrations/mercury";
import { ga4PickProperty, klaviyoPickList, notionPickJobPage, metaSetAccount, metaSetTarget, mcpDisconnect, mcpSaveKey, vaultReseal } from "@/dashboard/connectionActions";
import { ga4PropertyList } from "@/integrations/ga4";
import { when } from "@/dashboard/format";
import { emailState } from "@/integrations/email";
import { setupCheck, type SetupCheck } from "@/core/setup-check";
import { CHECKS, CHECK_OF_MCP, type CheckTile } from "@/core/setup-check-rules";
import { SetupCheckCard } from "@/dashboard/components/setupCheck";
import { atLeast, type Role } from "@/core/roles";
import { SERVER_TOOL_TEXT, SIGN_IN_WORD, limitLines, mergedLog, scopeChips, signInKind, signInState } from "@/core/connection-tools-rules";
import type { CrewFloor } from "@/dashboard/data";
import type { Connection } from "@/dashboard/connections";
import { keyUseToday, type KeyUse } from "@/core/vault-uses";
import { todayLine } from "@/core/vault-use-rules";

/** A sign-in's state for its row: status and log, and what its kind adds (lists, account, properties, ad accounts, targets, setup check, GitHub). */
export interface McpView { status: McpStatus | null; lists: { id: string; name: string }[] | null; listsProblem: string | null; properties?: { id: string; name: string; account: string }[] | null; targets?: Record<string, number | null> | null; ads?: { accounts: AccountRow[]; picked: string[] } | null; log: McpLogRow[]; org?: string | null; orgProblem?: string | null; check?: { tile: CheckTile; initial: SetupCheck | null; owner: boolean; approver: boolean } | null; github?: GitHubView | null; shopify?: ShopifyFormView | null }

const KEY_HINT: Partial<Record<McpId, string>> = { mercury_files: "secret-token:mercury_…", klaviyo_drafts: "pk_…", stripe: "rk_live_…", stripe_drafts: "rk_live_…", browser: "bb_live_…" };
const EYE = "M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z M12 9a3 3 0 1 0 0 6a3 3 0 1 0 0-6";
const HAND = "M18 11V6a2 2 0 0 0-4 0v5M14 10V4a2 2 0 0 0-4 0v6M10 10.5V6a2 2 0 0 0-4 0v8a8 8 0 0 0 16 0v-3a2 2 0 0 0-4 0";
const LOCK = "M5 11h14v10H5z M8 11V7a4 4 0 0 1 8 0v4";
const CHECK = "M5 12l5 5L20 7";
const Svg = ({ d, size = 18, stroke = "currentColor" }: { d: string; size?: number; stroke?: string }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={stroke} strokeWidth={2.2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={d} /></svg>
);

/** What Disconnect does, on its confirm: the one place the per-kind words stay. */
function disconnectBody(id: McpId, name: string): string {
  const auth = MCP_SERVERS[id].auth;
  if (id === "github") return "The OPERATOR app’s install is forgotten here and job steps can’t read GitHub until you connect again. OPERATOR keeps no GitHub sign-in, so to remove the app from GitHub too, uninstall it in GitHub’s settings.";
  if (auth === "meta") return "It is forgotten here. Meta has no way to cancel one sign-in without the other, so to remove OPERATOR from Facebook entirely open Facebook Settings, Business integrations.";
  if (auth === "instagram") return "It is forgotten here. Instagram has no way for an app to cancel a sign-in, so to remove OPERATOR from Instagram entirely open Instagram Settings, Website permissions, Apps and websites.";
  if (auth === "square") return "Square is asked to cancel the sign-in, and it is forgotten here. Square cancels every sign-in this business gave OPERATOR, so nothing of it stays.";
  if (auth === "google") return "Google is asked to cancel the sign-in, and it is forgotten here. Google may cancel the business’s other Google sign-ins too (they use the same app); if one shows Paused, tap Sign in again there.";
  if (auth === "token") return `The key is forgotten here. Job steps and reports that use ${name} get an error until you paste a key again.`;
  return `${name} is asked to cancel the sign-in, and it is forgotten here. Job steps that read it get an error until you connect again.`;
}

/** The account a sign-in reached, for its "wrong account?" line. */
function accountOf(id: McpId, v: McpView): string | null {
  const s = v.status?.settings ?? {};
  if (id === "mercury") return v.org ?? null;
  if (id === "github") return v.github?.accounts.join(", ") || s.accounts || null;
  return s.mailbox || s.company || s.business || null;
}

/** One sign-in's row: what it is for, what it may reach, how it is, and its buttons. */
function SignInRow({ id, v, tz, first, used }: { id: McpId; v: McpView; tz: string; first: boolean; used: string | null }) {
  const srv = MCP_SERVERS[id];
  const s = v.status;
  const st = signInState(s);
  const kind = signInKind(srv);
  const oauth = srv.auth !== "token";
  const connect = id === "github" ? GITHUB_CONNECT : `/connections/${id}/connect`;
  const renewed = v.log.find((e) => e.event === "refreshed")?.at ?? null;
  const account = st === "on" ? accountOf(id, v) : null;
  const sub = st === "missing" ? MCP_MISSING
    : st === "new" ? srv.signInHint
    : st === "paused" ? `${s!.lastError ?? "The sign-in stopped working"}. Job steps can’t reach it until you ${oauth ? "sign in again" : "paste a new key"}.`
    : [s!.connectedAt ? `${oauth ? "Signed in" : "Key saved"} ${when(s!.connectedAt, tz)}` : oauth ? "Signed in" : "Key saved", renewed ? `renewed ${when(renewed, tz)}` : null, srv.auth === "oauth" ? (s!.toolsCheckedAt ? `tools checked ${when(s!.toolsCheckedAt, tz)}` : "tools not checked yet") : null].filter(Boolean).join(" · ");
  const chips = scopeChips(srv);
  return (
    <div className={`si-row${first ? "" : " line"}`}>
      <i className={`si-ic k-${kind}`}><Svg d={kind === "write" ? HAND : EYE} size={20} /></i>
      <span className="si-what">
        <b>{srv.name}</b>
        <span className="si-job">{srv.job}</span>
        <span className="si-scope">{chips.map((c) => <code key={c}>{c}</code>)}<span>{srv.scopeWords}</span></span>
      </span>
      <span className="si-st">
        <span className={`si-word s-${st}`}><i />{SIGN_IN_WORD[st]}</span>
        {st !== "new" && st !== "missing" && <span className="si-sub">{sub}</span>}
      </span>
      <span className="si-btns">
        {oauth && st === "new" && <a className="btn dark sm" href={connect}>Connect</a>}
        {oauth && (st === "on" || st === "paused") && <a className={`btn ${st === "paused" ? "dark" : "outline"} sm`} href={connect}>{id === "github" ? "Connect again" : "Sign in again"}</a>}
        {(st === "on" || st === "paused") && (
          <details className="si-more">
            <summary aria-label={`More for ${srv.name}`}>···</summary>
            <div className="si-menu">
              {!oauth && (v.shopify
                ? <ShopifyConnectForm store={v.shopify.store} clientId={v.shopify.clientId} save={setupShopifyConnect} replace />
                : <KeyForm label={`New ${srv.name} key`} save={mcpSaveKey.bind(null, id)} placeholder={KEY_HINT[id]} replace />)}
              <ActionButton className="btn outline sm" action={mcpDisconnect.bind(null, id)} confirm={{ title: `Disconnect ${srv.name}?`, body: disconnectBody(id, srv.name), confirmLabel: "Disconnect", kind: "danger" }}>Disconnect</ActionButton>
            </div>
          </details>
        )}
      </span>
      {(st === "new" || st === "missing") && (
        <div className="si-below">
          {st === "new" && !oauth && (v.shopify
            ? <ShopifyConnectForm store={v.shopify.store} clientId={v.shopify.clientId} oneClick={v.shopify.oneClick} save={setupShopifyConnect} />
            : <KeyForm label={`${srv.name} key`} save={mcpSaveKey.bind(null, id)} placeholder={KEY_HINT[id]} />)}
          <span className="si-sub">{sub}</span>
        </div>
      )}
      {st === "on" && Object.entries(s!.toolsOff).map(([t, why]) => (
        <div key={t} className="si-below"><span className="si-warn"><b>{SERVER_TOOL_TEXT[id][t]?.label ?? t}</b> is off: {offWhy(why)}. Everything else works. Sign in again to turn it back on.</span></div>
      ))}
      {used && st === "on" && <div className="si-below"><span className="si-sub">{used}</span></div>}
      {account && <div className="si-below"><span className="si-sub">Reaches <b>{account}</b>. Wrong one? Disconnect under ···, then connect the right account.</span></div>}
      {st === "on" && id === "mercury" && !v.org && v.orgProblem && <div className="si-below"><span className="si-sub">Couldn’t read which organization this is: {v.orgProblem}</span></div>}
    </div>
  );
}

/** The settings a sign-in adds, each a small titled block. Null when it adds none. */
function settingsFor(id: McpId, v: McpView) {
  const s = v.status;
  if (!s?.connected || s.paused) return null;
  const head = (t: string, sub: string) => <span className="si-sh"><b>{t}</b><span>{sub}</span></span>;
  if (id === "meta") return (
    <div className="si-set">
      {head("Ad accounts jobs may use", "Job steps read, check and pause ads only in the ones turned on.")}
      {v.listsProblem && <span className="soft-box">Couldn’t read the ad accounts: {v.listsProblem}</span>}
      {v.ads && !v.ads.accounts.some((a) => v.ads!.picked.includes(a.id)) && <span className="si-warn">Pick the ad accounts jobs may use. Until you do, no step can read any.</span>}
      {(v.ads?.accounts ?? []).map((a) => (
        <span key={a.id} className="si-item">
          <span className="si-it"><b>{a.name || a.id}</b><small>{a.id} · {a.currency} · spent {a.spent_all_time.toLocaleString("en-US")} all time</small></span>
          {!a.active && <span className="pill sm" style={{ background: "var(--track)", color: "var(--ink2)" }}>Not active</span>}
          <OnOffSwitch label={`${a.name || a.id}: jobs may use it`} value={v.ads!.picked.includes(a.id)} act={metaSetAccount.bind(null, a.id)} />
        </span>
      ))}
    </div>
  );
  if (id === "meta_pauses") return (
    <div className="si-set">
      {head("Your cost targets", "A pause is proposed only for a running ad over its target. Blank means never paused on it.")}
      {RESULT_KINDS.map((k) => <TargetForm key={k} label={`Cost per ${RESULT_LABEL[k]}`} current={v.targets?.[k] ?? null} save={metaSetTarget.bind(null, k)} />)}
    </div>
  );
  if (id === "ga4") return (
    <div className="si-set">
      {head("The property jobs read", "Every Analytics tool reads this one property.")}
      {v.listsProblem && <span className="soft-box">Couldn’t read the properties: {v.listsProblem}</span>}
      {(v.properties ?? []).map((p) => (
        <span key={p.id} className="si-item">
          <span className="si-it"><b>{p.name || p.id}</b><small>{p.account} · {p.id}</small></span>
          {s.settings.propertyId === p.id ? <span className="pill sm" style={{ background: "var(--mint-soft)", color: "var(--mint-ink)" }}>Reporting</span> : <ActionButton className="btn outline sm" action={ga4PickProperty.bind(null, p.id)}>Use this one</ActionButton>}
        </span>
      ))}
    </div>
  );
  if (id === "klaviyo") return (
    <div className="si-set">
      {head("The email list to count", "Email list size counts the profiles on this list.")}
      {v.listsProblem && <span className="soft-box">Couldn’t read the lists: {v.listsProblem}</span>}
      {(v.lists ?? []).map((l) => (
        <span key={l.id} className="si-item">
          <span className="si-it"><b>{l.name || l.id}</b></span>
          {s.settings.emailListId === l.id ? <span className="pill sm" style={{ background: "var(--mint-soft)", color: "var(--mint-ink)" }}>Counted</span> : <ActionButton className="btn outline sm" action={klaviyoPickList.bind(null, l.id)}>Count this one</ActionButton>}
        </span>
      ))}
    </div>
  );
  if (id === "notion") {
    // the default page for job pages (every connector tool in jobs slice 2): a step that names no page writes under it
    const def = defaultPageOf(s.settings);
    return (
      <div className="si-set">
        {head("Default page for job pages", "A step with Write a Notion page adds its page here unless the step names its own page. Share pages with OPERATOR in Notion first.")}
        {def
          ? <span className="si-item"><span className="si-it"><b>{def.label}</b><small>{def.id}</small></span><span className="pill sm" style={{ background: "var(--mint-soft)", color: "var(--mint-ink)" }}>Default</span><ActionButton className="btn outline sm" action={notionPickJobPage.bind(null, "")}>Clear</ActionButton></span>
          : <span className="si-sub">No default page yet.</span>}
        <PageLinkForm label="Paste a Notion page link" has={!!def} save={notionPickJobPage} />
      </div>
    );
  }
  if (id === "github") return <div className="si-set">{head("Repos jobs may read", "Every GitHub tool reads only these. A step never names a repo itself.")}<GitHubRepos g={v.github ?? null} change={slugOk(env.githubAppSlug) ? installUrl(env.githubAppSlug) : null} /></div>;
  return null;
}

/** One banner when sign-ins are locked with an older key, or the vault key is missing. */
function VaultBanner({ v }: { v: VaultState | null }) {
  if (!v) return null;
  const text = !v.keySet ? (v.tooShort ? `MCP_SECRET_KEY is too short. ${VAULT_MISSING}` : VAULT_MISSING)
    : v.unreadable.length ? `${v.unreadable.join(", ")} can’t be unlocked: sign in again.`
    : v.onOtherKey.length ? `${v.onOtherKey.length} sign-in${v.onOtherKey.length === 1 ? " is" : "s are"} locked with an older key.` : null;
  if (!text) return null;
  return (
    <div className="si-vault"><Svg d={LOCK} /><span>{text}</span>{v.keySet && v.onOtherKey.length > 0 && <ActionButton className="btn dark sm" action={vaultReseal}>Re-lock now</ActionButton>}</div>
  );
}

/** One built-in sign-in's view: its status and log, then what its kind adds (lists, account, properties, setup check, GitHub). */
export async function mcpViewOf(id: McpId, role: Role): Promise<McpView> {
  const [status, log] = await Promise.all([mcpStatus(id), mcpLog(id, 12)]);
  const live = !!status?.connected && !status.paused;
  const problem = (e: unknown) => (e instanceof Error ? e.message : String(e)).slice(0, 200);
  // card 281/282: the setup check of this tool (Analytics once a property is picked)
  const tile = CHECK_OF_MCP[id] ?? null;
  const checks = !!tile && live && (id !== "ga4" || !!status?.settings.propertyId);
  // what this kind of connection adds, all at once (card 302)
  const none = { v: null, p: null };
  const [lists, org, properties, initial, github, own, ads, targets] = await Promise.all([
    live && id === "klaviyo" ? klaviyoLists().then((v) => ({ v, p: null }), (e) => ({ v: null, p: problem(e) })) : none,
    live && id === "mercury" ? mercuryOrgName().then((v) => ({ v, p: null }), (e) => ({ v: null, p: problem(e) })) : none,
    live && id === "ga4" ? ga4PropertyList().then((v) => ({ v, p: null }), (e) => ({ v: null, p: problem(e) })) : none,
    checks ? setupCheck(tile!).catch(() => null) : null,
    status?.connected && id === "github" ? githubView().catch(() => null) : null,
    id === "shopify" ? settings() : null,
    live && id === "meta" ? metaAccountChoices().then((v) => ({ v, p: null }), (e) => ({ v: null, p: problem(e) })) : none,
    // the owner's cost targets sit with the sign-in that pauses, read here and by the gateway
    id === "meta_pauses" ? metaTargets().catch(() => null) : null,
  ]);
  const check = checks ? { tile: tile!, initial, owner: atLeast(role, "owner"), approver: atLeast(role, "approver") } : null;
  return { status, lists: lists.v, listsProblem: lists.p ?? properties.p ?? ads.p, properties: properties.v, ads: ads.v, targets, log, org: org.v, orgProblem: org.p, check, github, shopify: own ? { store: own.shopifyDomain ?? "", clientId: own.shopifyClientId ?? "", oneClick: shopifyAppShown() } : null };
}

/** The Sign-ins tab: every sign-in of the connection, read at once (docs/speed.md), in the mockup's sections. */
export async function SignIns({ c, f, role, note }: { c: Connection; f: CrewFloor; role: Role; note: { ok: boolean; text: string } | null }) {
  const ids: McpId[] = c.mcp ? [c.mcp, ...(c.mcpMore ?? [])] : [];
  const [views, vault, line, uses] = await Promise.all([
    Promise.all(ids.map(async (id) => ({ id, v: await mcpViewOf(id, role) }))),
    ids.length ? vaultState() : null,
    c.id === "email" ? emailState() : null,
    // Key use (vault hardening slice 2): one line per sign-in, opened today in the business's zone
    ids.length ? keyUseToday(ids, f.tz).catch((): KeyUse | null => null) : null,
  ]);
  const usedLine = (id: string) => { const l = uses?.lines.find((x) => x.conn === id); return todayLine(l, l?.run ? uses!.names[l.run] ?? null : null); };
  const noteBox = note && <span className={`si-note${note.ok ? " ok" : " bad"}`}>{note.text}</span>;
  if (!ids.length) {
    const missing = c.checks.filter((k) => !f.health[k.key]);
    return (
      <div className="cx-signins">
        {noteBox}
        {line && <span className={`si-note${line.ok ? " ok" : ""}`}>{line.text}</span>}
        {!line && missing.map((k) => <span key={k.key} className="si-note">{k.setup}</span>)}
        {!line && !missing.length && <span className="si-sub">Set up. Nothing to sign in to here.</span>}
      </div>
    );
  }
  const servers = ids.map((id) => MCP_SERVERS[id]);
  const shown = views.map((x) => ({ id: x.id, el: settingsFor(x.id, x.v) })).filter((x) => x.el !== null);
  const checkView = views.find((x) => x.v.check)?.v.check ?? null;
  const limits = limitLines(c.name, servers);
  const history = mergedLog(views.map((x) => ({ name: MCP_SERVERS[x.id].name, log: x.v.log })));
  const last = history[0] ?? null;
  return (
    <div className="cx-signins">
      {noteBox}
      <VaultBanner v={vault} />
      <section className="cx-group">
        <div className="cx-gh"><h2>{ids.length === 1 ? "Sign-in" : `${ids.length} sign-ins, one job each`}</h2><span>{ids.length === 1 ? "It asks only for what its tools need; anything more is refused." : "Each asks only for what its tools need; anything more is refused."}</span></div>
        <div className="cx-list">{views.map((x, i) => <SignInRow key={x.id} id={x.id} v={x.v} tz={f.tz} first={i === 0} used={usedLine(x.id)} />)}</div>
      </section>
      {(shown.length > 0 || checkView) && (
        <section className="cx-group">
          <div className="cx-gh"><h2>Settings</h2></div>
          <div className="si-sets">
            {shown.map((x) => <div key={x.id} className="si-setw">{x.el}</div>)}
            {checkView && <SetupCheckCard tile={checkView.tile} name={CHECKS[checkView.tile].name} mark={TILE_BY_ID[checkView.tile]?.mcp ? markOfServer(TILE_BY_ID[checkView.tile].mcp!) : null} initial={checkView.initial} owner={checkView.owner} approver={checkView.approver} auto={false} />}
          </div>
        </section>
      )}
      <section className="cx-group">
        <div className="cx-gh"><h2>How it’s limited</h2></div>
        <div className="si-limits">{limits.map((l) => <span key={l}><Svg d={CHECK} size={16} stroke="var(--mint-ink)" />{l}</span>)}</div>
      </section>
      {history.length > 0 && (
        <details className="cx-group si-hist">
          <summary className="cx-gh"><h2>History</h2><span>Last: {EVENT_LABEL[last!.event]?.toLowerCase() ?? last!.event}, {when(last!.at, f.tz)}</span><em>Show all</em></summary>
          <div className="si-log">{history.map((e, i) => <div key={i}><span>{when(e.at, f.tz)}</span><span>{e.who ? `${e.who}: ` : ""}{EVENT_LABEL[e.event] ?? e.event}{e.detail && e.event !== "resealed" ? `: ${e.detail}` : ""}</span></div>)}</div>
        </details>
      )}
    </div>
  );
}
