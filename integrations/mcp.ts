import "server-only";
// MCP connections (docs/company-mode.md, slice 6): our runner's own client for an MCP server
// (Streamable HTTP, JSON-RPC), and the sign-in that gives it a token. Only `callMcpTool` reaches a
// server's tools, and it calls only what core/mcp-rules.ts names for that server: read tools.
//
// Sign-ins are kept in the token vault (core/vault.ts, docs/mcp-everywhere.md slice 2): sealed in
// mcp_connections with the org's own data key (org_keys, docs/tenancy.md slice 4), which is kept
// wrapped by MCP_SECRET_KEY, a key of its own. Tokens never reach a model, the browser,
// the run log or an error message (scrubSecrets), are never sent on after a redirect, and are
// revoked at the server on Disconnect where it allows. Every sign-in event is logged, without
// token values, in mcp_connection_events.
import { traced } from "@/core/trace";
import { createHash, randomBytes } from "node:crypto";
import { lookup } from "node:dns/promises";
import { db } from "@/core/db";
import { env } from "@/core/env";
import {
  offTools, offWords, sentInputs, GOOGLE_AUTH, META_AUTH, INTUIT_AUTH, isMeta, isAppSignIn, isGitHubApp, MCP_IDS, MCP_PROTOCOL, MCP_SERVERS, TOOL_CHECK_HOURS, isMcpId, authorizeUrl, grantedScopes, scopeProblem, usesConnect, checkTools, checkedTools, isHosted, mayWrite, listedTools, toolCheckNote, discoveryUrls, mayCall, mayReport, needsRefresh, leaseHeld, renewFailure, RENEW_LEASE_MS, RENEW_WAIT_MS, toolUpdateNote, parseRpc, pickScopes, readAuthServer, readTokens, resourceOf, scrubSecrets, toolPayload,
  type AuthServer, type McpEvent, type McpId, type Tokens, statusMap, type StatusRow,
} from "@/core/mcp-rules";
import { MIN_SECRET_CHARS, envWrapper, isBound, keyIdOf, kmsWrapper, newDataKey, open as openWith, seal as sealWith, vaultKey, type KeyWrapper, type VaultKey } from "@/core/vault";
import { keyService, kmsSetup } from "@/integrations/kms";
import { wrappedBy, type VaultLock } from "@/core/kms-rules";
import { canDestroy, type KeyInfo } from "@/core/key-change-rules";
export type { VaultLock } from "@/core/kms-rules";
import { orgId } from "@/core/tenancy";
import { countUse } from "@/core/vault-uses";
import { openerNow, withUseBy } from "@/core/vault-use-by";
import { MODEL_PROVIDERS, PROVIDER_BY_ID, checkAnswer, errorSaid, readModelKey, type ModelProvider } from "@/core/model-key-rules";
import { HOOK_ID, SOURCES, SOURCE_BY_ID, readSigningSecret, type EventSource } from "@/core/event-rules";
import { mercurySigned, sameId, shopifySigned, stripeSigned, wooSigned } from "@/core/event-signature";
import { afterFire, readRoutine, routineVaultId, TASK_PLACE } from "@/core/routine-rules";
import { postFire } from "./claude-routine";
import { looksLikeNotionKey } from "@/core/notion-blocks";
import { checkNotionKey, notionServer } from "./notion-server";
import { appRefresh, appTradeCode, checkShopifyApp, checkShopifyKey, shopifyServer } from "./shopify-server";
import { APP_READ_SCOPES, appKey, appNeedsRefresh, dormantRefreshDue, CLAIM_MINUTES, grantedWrites, missingWrites, safeBack, scopeGapWords, scopeGaps, scopesToAsk, authorizeUrl as shopifyAuthorizeUrl, checkShopifySigned, grantProblem, validShop, type AppTokens } from "@/core/shopify-oauth-rules";
import { webhookHmacOk } from "@/core/shopify-webhook-rules";
import { checkMercuryFilesKey, mercuryFilesServer } from "./mercury-files-server";
import { checkKlaviyoDraftsKey, klaviyoDraftsServer } from "./klaviyo-drafts-server";
import { looksLikeKlaviyoKey } from "@/core/klaviyo-draft-rules";
import { looksLikeMercuryToken } from "@/core/mercury-rules";
import { shopifyKeyKind } from "@/core/shopify-queries";
import { gmailMailbox, gmailServer } from "./gmail-server";
import { ga4Properties, ga4Server } from "./ga4-server";
import { calendarServer, calendarWho } from "./calendar-server";
import { checkMailchimpKey, mailchimpServer } from "./mailchimp-server";
import { checkWooKey, wooServer } from "./woo-server";
import { checkHubSpotKey, hubspotServer } from "./hubspot-server";
import { apolloServer, checkApolloKey } from "./apollo-server";
import { checkMetaSignIn, metaAccountsSeen, metaServer } from "./meta-server";
import { PICKED_SETTING, readPicked, togglePicked, writePicked, type AccountRow } from "@/core/meta-rules";
import { looksLikeHubSpotKey } from "@/core/hubspot-rules";
import { looksLikeApolloKey } from "@/core/apollo-rules";
import { looksLikeWooKey } from "@/core/woo-rules";
import { looksLikeMailchimpKey } from "@/core/mailchimp-rules";
import { checkStripeDraftsKey, checkStripeReadKey, stripeServer } from "./stripe-server";
import { browserServer, checkBrowserbaseKey, endSession, forgetContext, startLiveSignIn } from "./browser-server";
import { SITE_CAPS, readSiteRow, signInFor } from "@/core/browser-site-rules";
import { quickbooksCompany, quickbooksServer } from "./quickbooks-server";
import { QBO_BASE, QBO_SANDBOX_BASE, realmOk } from "@/core/quickbooks-rules";
import { squareServer, squareWho } from "./square-server";
import { instagramServer, instagramWho } from "./instagram-server";
import { tiktokServer, tiktokWho } from "./tiktok-server";
import { IG_AUTH, igAuthorizeUrl, igCode, igPermissionProblem, igShouldRenew, readIgShortToken } from "@/core/instagram-rules";
import { TT_AUTH, ttAuthorizeUrl, ttGrantedScopes } from "@/core/tiktok-rules";
import { SQUARE_HOST, SQUARE_SANDBOX_HOST, squareAuth, squareAuthorizeUrl, squareExpiresIn, squareScopeProblem } from "@/core/square-rules";
import { looksLikeStripeKey } from "@/core/stripe-rules";
import { githubInstallations, githubOpenWork, githubPull, githubReachableRepos, githubRepoLines, githubRevokeUserToken, githubServer, type GitHubApp } from "./github-server";
import type { PrHead, RepoWork } from "@/core/code-work-rules";
import { GITHUB_AUTH, NO_INSTALL, installUrl, slugOk, readRepos, toggleRepo, writeRepos, type Installation } from "@/core/github-rules";
import {
  CUSTOM_ID, MAX_CUSTOM_SERVERS, acceptTools, cantTurnOn, customArgs, customReply, checkAddress, checkCustomTools, checkLabel, checkLine, checkPins, checkScopes, checkServerName, customCheckNote, isCustomId, isPublicIp, looksLikeKey, readToolList,
  type CustomAuth, type CustomServer, type CustomTool, type ToolOn,
} from "@/core/custom-mcp-rules";
import { cantTurnOnHosted, isExtraServer, keepListed, keepOn, turnOn } from "@/core/hosted-tool-rules";
import { findNumbers, readSeen, unpinned, type SeenTool } from "@/core/goal-number-rules";

const TIMEOUT_MS = 25_000;
/** A custom server gets less time per call than a built-in one. */
const CUSTOM_TIMEOUT_MS = 15_000;
const CLIENT_NAME = "OPERATOR Control Room";

// ---- The vault's keys.

const usable = (s: string | undefined) => !!s && s.length >= MIN_SECRET_CHARS;
export const VAULT_MISSING = `Set MCP_SECRET_KEY in Vercel (at least ${MIN_SECRET_CHARS} characters, made with openssl rand -base64 32) so sign-ins can be locked.`;

/** The env key and the old one: they wrap each org's data key, and open sign-ins sealed before slice 4 and the sign-in cookie. */
function keys(): { current: VaultKey | null; all: VaultKey[] } {
  const current = usable(env.mcpSecretKey) ? vaultKey(env.mcpSecretKey!) : null;
  const all: VaultKey[] = [];
  if (current) all.push(current);
  if (usable(env.mcpSecretKeyOld)) all.push(vaultKey(env.mcpSecretKeyOld!));
  return { current, all };
}
/** Whether MCP_SECRET_KEY is set and long enough. */
export const vaultReady = () => usable(env.mcpSecretKey);
/** For the short-lived sign-in cookie only (it never reaches the database): the env key. */
function seal(value: unknown): string {
  const k = keys().current;
  if (!k) throw new Error(VAULT_MISSING);
  return sealWith(value, k);
}
function open<T>(sealed: string): T | null { return openWith<T>(sealed, keys().all); }

// ---- Each org's data key (docs/tenancy.md, slice 4). Kept in org_keys, made the first time an org saves a
// sign-in, and wrapped by the key service (AWS KMS, integrations/kms.ts) when it is set up, else by MCP_SECRET_KEY.
// With the key service on, MCP_SECRET_KEY only opens rows not moved yet, and each moves on its next read
// (unwrapRow) or the scheduler's round (moveOrgKey); it never wraps a key again (docs/tenancy.md, "The key service").

function wrappers(): { current: KeyWrapper | null; all: KeyWrapper[] } {
  const svc = keyService();
  const kms = svc ? kmsWrapper(svc) : null;
  const fromEnv = usable(env.mcpSecretKey) ? envWrapper(env.mcpSecretKey!) : null;
  const all: KeyWrapper[] = [];
  if (kms) all.push(kms);
  if (fromEnv) all.push(fromEnv);
  if (usable(env.mcpSecretKeyOld)) all.push(envWrapper(env.mcpSecretKeyOld!));
  return { current: kms ?? fromEnv, all };
}

interface OrgKeyRow {
  key_id: string; wrapped: string; wrap_key_id: string; created_at?: string | null;
  // Change key (vault hardening slice 3): the old key, kept wrapped until every value is locked again with the new one
  prev_key_id?: string | null; prev_wrapped?: string | null; prev_wrap_key_id?: string | null; changed_at?: string | null;
  /** false before 20270326090000_org_keys_change.sql is applied */
  changeCols?: boolean;
}
const ORG_KEY_MS = 5 * 60_000;
const orgKeyCache = new Map<string, { key: VaultKey; prev: VaultKey | null; at: number }>();
const KEY_COLS = "key_id, wrapped, wrap_key_id, created_at";
const KEY_MISSING = "The org_keys table isn't set up yet: apply 20261206090000_org_keys.sql.";
export const KEY_CHANGE_MISSING = "Changing the key needs one database update first: apply 20270326090000_org_keys_change.sql.";
const CANT_OPEN_KEY = "This org's vault key can't be opened with MCP_SECRET_KEY or MCP_SECRET_KEY_OLD.";

async function readOrgKeyRow(): Promise<OrgKeyRow | null> {
  const full = await db().from("org_keys").select(`${KEY_COLS}, prev_key_id, prev_wrapped, prev_wrap_key_id, changed_at`).maybeSingle();
  if (!full.error) return full.data ? { ...(full.data as OrgKeyRow), changeCols: true } : null;
  if (!missing(full.error.message)) throw new Error(full.error.message);
  // before 20270326090000_org_keys_change.sql there are no prev_* columns: read the row without them
  const { data, error } = await db().from("org_keys").select(KEY_COLS).maybeSingle();
  if (error) throw new Error(missing(error.message) ? KEY_MISSING : error.message);
  return data ? { ...(data as OrgKeyRow), changeCols: false } : null;
}

/** The old key kept during a change (docs/tenancy.md, "Changing a business's key"); null when there is none or it can't be opened. */
async function unwrapPrev(row: OrgKeyRow, org: string): Promise<VaultKey | null> {
  if (!row.prev_key_id || !row.prev_wrapped || !row.prev_wrap_key_id) return null;
  const w = wrappers().all.find((x) => x.id === row.prev_wrap_key_id);
  try {
    const k = w ? await w.unwrap(row.prev_wrapped, org) : null;
    return k && k.id === row.prev_key_id ? k : null;
  } catch (e) { console.error("[vault] old key", e instanceof Error ? e.message : e); return null; }
}

/** Unwraps an org's data key with whichever wrapping key wrapped it, and rewraps it onto the current one. */
async function unwrapRow(row: OrgKeyRow, org: string): Promise<VaultKey | null> {
  const { current, all } = wrappers();
  const w = all.find((x) => x.id === row.wrap_key_id);
  const k = w ? await w.unwrap(row.wrapped, org) : null;
  if (!k || k.id !== row.key_id) return null;
  if (current && w !== current) {
    // best effort: a key service that can't be reached, or a migration not applied yet, never stops this read
    try {
      const movedFrom = current.id.startsWith("kms:") && row.wrap_key_id.startsWith("env:") ? { moved_from: row.wrap_key_id } : {};
      const { error } = await db().from("org_keys").update({ wrapped: await current.wrap(k, org), wrap_key_id: current.id, ...movedFrom, updated_at: new Date().toISOString() }).eq("key_id", row.key_id);
      if (error) console.error("[vault] rewrap", error.message);
    } catch (e) { console.error("[vault] rewrap", e instanceof Error ? e.message : e); }
  }
  return k;
}

/**
 * The current org's data key. With `make`, one is made (and wrapped) when the org has none.
 * Null when the org has none yet, or no wrapping key opens it.
 */
async function orgKey(make: boolean): Promise<VaultKey | null> {
  return (await orgKeys(make))?.key ?? null;
}

/** The current org's data key and, while a key change is under way, the old one, so every value still opens. */
async function orgKeys(make: boolean): Promise<{ key: VaultKey; prev: VaultKey | null } | null> {
  const org = await orgId();
  const hit = orgKeyCache.get(org);
  if (hit && Date.now() - hit.at < ORG_KEY_MS) return hit;
  let row = await readOrgKeyRow();
  if (!row && make) {
    const w = wrappers().current;
    if (!w) throw new Error(VAULT_MISSING);
    const k = newDataKey();
    const { error } = await db().from("org_keys").insert({ key_id: k.id, wrapped: await w.wrap(k, org), wrap_key_id: w.id });
    if (error && error.code !== "23505") throw new Error(error.message);
    row = await readOrgKeyRow();
  }
  if (!row) return null;
  const k = await unwrapRow(row, org);
  if (!k) return null;
  const v = { key: k, prev: await unwrapPrev(row, org), at: Date.now() };
  orgKeyCache.set(org, v);
  return v;
}

/** Who locks this org's data key, for Settings › System: the key service, MCP_SECRET_KEY, or none made yet. Never shows a key. */
export async function vaultLock(): Promise<VaultLock | null> {
  const { setup, problem } = kmsSetup();
  try {
    const { data, error } = await db().from("org_keys").select("wrap_key_id, moved_from").maybeSingle();
    // before 20270324090000_org_keys_kms.sql there is no moved_from: read the row without it
    const row = error ? await readOrgKeyRow().then((r) => r && { wrap_key_id: r.wrap_key_id, moved_from: null }) : (data as { wrap_key_id: string; moved_from: string | null } | null);
    const envNow = usable(env.mcpSecretKey) ? envWrapper(env.mcpSecretKey!).id : null;
    return {
      by: wrappedBy(row?.wrap_key_id ?? null), kmsOn: !!setup, kmsProblem: problem, region: setup?.region ?? null,
      oldEnvStillSet: !!row?.moved_from && row.moved_from === envNow, envKeySet: !!envNow,
    };
  } catch { return null; }
}

/**
 * The scheduler's round, as each org (docs/tenancy.md, "The key service"): with the key service on, an org's data
 * key still wrapped by MCP_SECRET_KEY is moved onto it now, so a business nobody opens doesn't stay on the old lock.
 * "moved", "kept" (already on the key service, or none made), or "off" (no key service). Throws when it can't be opened.
 */
export async function moveOrgKey(): Promise<"moved" | "kept" | "off"> {
  const current = wrappers().current;
  if (!current || !current.id.startsWith("kms:")) return "off";
  const row = await readOrgKeyRow();
  if (!row || row.wrap_key_id === current.id) return "kept";
  const k = await unwrapRow(row, await orgId());
  if (!k) throw new Error(CANT_OPEN_KEY);
  const after = await readOrgKeyRow();
  if (after?.wrap_key_id !== current.id) throw new Error("This org's vault key couldn't be moved onto the key service: is 20270324090000_org_keys_kms.sql applied, and does the key service answer?");
  orgKeyCache.delete(await orgId());
  return "moved";
}

/** Seals a sign-in for the database: the current org's data key, bound to the org. */
async function sealSecret(value: unknown): Promise<string> {
  const k = await orgKey(true);
  if (!k) throw new Error(CANT_OPEN_KEY);
  return sealWith(value, k, await orgId());
}

/**
 * Opens a saved sign-in: the org's data key for a v3 value (or the old one while a key change is under way), the
 * env keys for one sealed before slice 4. A value sealed with a key this instance hasn't read yet (another instance
 * changed the key) reads the keys again once.
 */
async function openSecret<T>(sealed: string): Promise<T | null> {
  if (!isBound(sealed)) return openWith<T>(sealed, keys().all);
  const org = await orgId();
  const id = keyIdOf(sealed);
  let ks = await orgKeys(false);
  if (ks && ks.key.id !== id && ks.prev?.id !== id) { orgKeyCache.delete(org); ks = await orgKeys(false); }
  return ks ? openWith<T>(sealed, ks.prev ? [ks.key, ks.prev] : [ks.key], org) : null;
}

// ---- Who a connection is for: a built-in server's profile in code, or a custom server's row.

interface Prof { id: string; name: string; url: string; kind: "oauth" | "google" | "meta" | "intuit" | "square" | "github" | "instagram" | "tiktok" | "token" | "custom"; customAuth?: CustomAuth; scopes: readonly string[] }
const builtIn = (id: McpId): Prof => ({ id, name: MCP_SERVERS[id].name, url: MCP_SERVERS[id].url, kind: MCP_SERVERS[id].auth, scopes: MCP_SERVERS[id].scopes });
const customProf = (c: CustomServer): Prof => ({ id: c.id, name: c.name, url: c.url, kind: "custom", customAuth: c.auth, scopes: c.scopes });
/** Signed in on the server's own page with dynamic client registration: hosted servers and custom ones that use it. */
const signsInOwnPage = (p: Prof) => p.kind === "oauth" || (p.kind === "custom" && p.customAuth === "oauth");
/** A pasted key rather than a sign-in page. */
const usesKey = (p: Prof) => p.kind === "token" || (p.kind === "custom" && p.customAuth === "key");

// ---- The stored connection.

interface Secret { clientId: string; clientSecret: string | null; tokenEndpoint: string; revocationEndpoint?: string | null; tokens: Tokens; /** a worker renewing it holds this lease until then (ms); see renew() */ renewing?: number }
/** A key pasted on Connections, for a server we run ourselves. */
interface KeySecret { key: string }
/** Sign in with Shopify (one-click Shopify connect, slice 1): one store's expiring tokens from OPERATOR's own app. */
interface ShopifyAppSecret { app: { shop: string; tokens: AppTokens } }
/** GitHub: only the App's installs the person who signed in could reach (id, account). No token: each call mints one. */
interface GitHubSecret { installations: Installation[] }
export interface McpStatus { connected: boolean; paused: boolean; connectedAt: string | null; lastError: string | null; settings: Record<string, string>; toolsCheckedAt: string | null; toolsSeen: string[]; toolsOff: Record<string, string> }
export interface McpLogRow { event: McpEvent; detail: string | null; at: string }
export const MCP_MISSING = "The MCP tables aren't set up yet: apply the mcp_connections, mcp_vault and mcp_tool_check migrations in supabase/migrations.";
const missing = (m: string) => /relation .* does not exist|schema cache|column .* does not exist/i.test(m);

type Row = { id: string; secret: string | null; settings: Record<string, string> | null; connected_at: string | null; last_error: string | null; paused_at: string | null; tools_seen: Record<string, string> | null; tools_checked_at: string | null; updated_at?: string | null };

async function row(id: string): Promise<Row | null> {
  const { data, error } = await db().from("mcp_connections").select("id, secret, settings, connected_at, last_error, paused_at, tools_seen, tools_checked_at, updated_at").eq("id", id).maybeSingle();
  if (error) throw new Error(missing(error.message) ? MCP_MISSING : error.message);
  return data as Row | null;
}

/** One line in the sign-in log. Best effort: a missing log never stops a run. Never a token. */
async function logEvent(id: string, event: McpEvent, detail?: string, secrets: (string | null | undefined)[] = []) {
  try { await db().from("mcp_connection_events").insert({ connection_id: id, event, detail: detail ? scrubSecrets(detail, secrets).slice(0, 300) : null }); } catch { /* the log is a record, not a gate */ }
}

/** The last few sign-in events for one server, newest first. */
export async function mcpLog(id: string, limit = 6): Promise<McpLogRow[]> {
  const { data, error } = await db().from("mcp_connection_events").select("event, detail, at").eq("connection_id", id).order("at", { ascending: false }).limit(limit);
  return error ? [] : (data as McpLogRow[]);
}

/** Whether the server is signed in, and its saved choices (the email list). Null when the tables are missing. */
export async function mcpStatus(id: string): Promise<McpStatus | null> {
  try {
    const r = await row(id);
    return { connected: !!r?.secret, paused: !!r?.paused_at, connectedAt: r?.connected_at ?? null, lastError: r?.last_error ?? null, settings: r?.settings ?? {}, toolsCheckedAt: r?.tools_checked_at ?? null, toolsSeen: Object.keys(r?.tools_seen ?? {}), toolsOff: offTools(r?.tools_seen) };
  } catch { return null; }
}

/**
 * Every signed-in connection's status in one query (card 202, docs/speed.md), for pages that show what is
 * set up. Reads no secret: a row counts as connected when it holds a sign-in. A server missing here is not connected.
 */
export async function mcpStatuses(): Promise<Record<string, McpStatus>> {
  const { data, error } = await db().from("mcp_connections").select("id, settings, connected_at, last_error, paused_at, tools_seen, tools_checked_at").not("secret", "is", null);
  if (error) throw new Error(missing(error.message) ? MCP_MISSING : error.message);
  return statusMap((data ?? []) as StatusRow[]);
}

export async function saveMcpSetting(id: McpId, name: string, value: string | null) {
  const r = await row(id);
  if (!r?.secret) throw new Error(`${MCP_SERVERS[id].name} isn't connected.`);
  const settings = { ...(r.settings ?? {}) };
  if (value == null) delete settings[name]; else settings[name] = value;
  const { error } = await db().from("mcp_connections").update({ settings, updated_at: new Date().toISOString() }).eq("id", id);
  if (error) throw new Error(error.message);
}

async function store(id: string, s: Secret | KeySecret | GitHubSecret | ShopifyAppSecret) {
  const now = new Date().toISOString();
  const { error } = await db().from("mcp_connections").upsert({ id, secret: await sealSecret(s), connected_at: now, last_error: null, paused_at: null, updated_at: now }, { onConflict: "id" });
  if (error) throw new Error(missing(error.message) ? MCP_MISSING : error.message);
}

/** Stops a connection until the owner signs in again, so a dead sign-in isn't retried on every call. */
async function pause(id: string, e: string, event: McpEvent, secrets: (string | null | undefined)[]) {
  const text = scrubSecrets(e, secrets).slice(0, 300);
  await db().from("mcp_connections").update({ last_error: text, paused_at: new Date().toISOString(), updated_at: new Date().toISOString() }).eq("id", id);
  await logEvent(id, event, text);
}

/** Counts one opened key for Key use (docs/tenancy.md, "Key use"): its connection id and what opened it, never the key. Never throws. */
async function noteUse(conn: string): Promise<void> {
  try { countUse(await orgId(), conn, openerNow()); } catch { /* no business named: nothing to count */ }
}

/** The sign-in, opened. Moves it onto the org's data key when it is sealed any other way. */
async function readSecret<T = Secret>(id: string, r: Row): Promise<T | null> {
  if (!r.secret) return null;
  const s = await openSecret<T>(r.secret);
  if (!s) return null;
  await noteUse(id);
  const k = isBound(r.secret) ? await orgKey(false) : null;
  if (!k || keyIdOf(r.secret) !== k.id) {
    try {
      const sealed = await sealSecret(s);
      const { error } = await db().from("mcp_connections").update({ secret: sealed, updated_at: new Date().toISOString() }).eq("id", id);
      if (!error) await logEvent(id, "resealed", `moved onto this org's key ${keyIdOf(sealed)}`);
    } catch (e) { console.error("[vault] reseal", e instanceof Error ? e.message : e); }
  }
  return s;
}

export interface VaultState { keySet: boolean; tooShort: boolean; oldKeySet: boolean; keyId: string | null; onOtherKey: string[]; unreadable: string[] }

/** Is MCP_SECRET_KEY set, and is every saved sign-in sealed with this org's data key. Never shows a key. */
export async function vaultState(): Promise<VaultState | null> {
  const { current } = keys();
  const base = { keySet: !!current, tooShort: !!env.mcpSecretKey && !current, oldKeySet: usable(env.mcpSecretKeyOld) };
  const { data, error } = await db().from("mcp_connections").select("id, secret").not("secret", "is", null);
  if (error) return null;
  let k: VaultKey | null = null;
  try { k = await orgKey(false); } catch { return null; }
  const rows = data as { id: string; secret: string }[];
  const opened = await Promise.all(rows.map(async (r) => ({ id: r.id, ok: (await openSecret(r.secret)) !== null, onOrgKey: !!k && isBound(r.secret) && keyIdOf(r.secret) === k.id })));
  return {
    ...base,
    keyId: k?.id ?? null,
    onOtherKey: opened.filter((r) => r.ok && !r.onOrgKey).map((r) => r.id),
    unreadable: opened.filter((r) => !r.ok).map((r) => r.id),
  };
}

/**
 * Re-seals every saved sign-in of the current org with its data key (made if it has none), and
 * rewraps that key with MCP_SECRET_KEY. After this, MCP_SECRET_KEY_OLD can be removed.
 */
export async function resealAll(): Promise<{ moved: number; unreadable: string[] }> {
  if (!keys().current) throw new Error(VAULT_MISSING);
  const k = await orgKey(true);
  if (!k) throw new Error(CANT_OPEN_KEY);
  const { data, error } = await db().from("mcp_connections").select("id, secret").not("secret", "is", null);
  if (error) throw new Error(missing(error.message) ? MCP_MISSING : error.message);
  let moved = 0;
  const unreadable: string[] = [];
  for (const r of data as { id: string; secret: string }[]) {
    if (isBound(r.secret) && keyIdOf(r.secret) === k.id) continue;
    const s = await openSecret<Secret>(r.secret);
    if (!s) { unreadable.push(r.id); continue; }
    const u = await db().from("mcp_connections").update({ secret: sealWith(s, k, await orgId()), updated_at: new Date().toISOString() }).eq("id", r.id);
    if (u.error) throw new Error(u.error.message);
    await logEvent(r.id, "resealed", `moved onto this org's key ${k.id}`);
    moved++;
  }
  return { moved, unreadable };
}

// ---- Change this business's key (vault hardening slice 3, decided 2026-12-21; docs/tenancy.md, "Changing a business's
// key"). The owner's tap makes a new data key; the old one is kept wrapped in prev_* so every value still opens while
// each is locked again with the new one, here and on the scheduler's rounds. Once none is left on the old key and
// KEY_SETTLE_MS has passed (longer than any instance keeps a key in memory), prev_* is cleared: the old key is gone.

interface Sealed { kind: "conn" | "site"; id: string; sealed: string }

/** Every saved value of this org that a business key seals: sign-ins and keys, and the Browser's saved sign-ins. */
async function sealedValues(): Promise<Sealed[]> {
  const [c, s] = await Promise.all([
    db().from("mcp_connections").select("id, secret").not("secret", "is", null),
    db().from("browser_sites").select("host, context_sealed").not("context_sealed", "is", null),
  ]);
  if (c.error) throw new Error(missing(c.error.message) ? MCP_MISSING : c.error.message);
  const out: Sealed[] = (c.data as { id: string; secret: string }[]).map((r) => ({ kind: "conn", id: r.id, sealed: r.secret }));
  // before 20270217090000_browser_sites.sql there are no saved site sign-ins
  if (!s.error) for (const r of s.data as { host: string; context_sealed: string }[]) out.push({ kind: "site", id: r.host, sealed: r.context_sealed });
  return out;
}

/** Locks every value not on the current key again with it. Each write only lands if the value didn't change meanwhile. */
async function relockAll(): Promise<{ relocked: number; unreadable: string[] }> {
  const org = await orgId();
  const row = await readOrgKeyRow();
  let ks = await orgKeys(false);
  // another instance changed the key since this one read it: read the keys again
  if (row && ks && (ks.key.id !== row.key_id || (ks.prev?.id ?? null) !== (row.prev_key_id ?? null))) { orgKeyCache.delete(org); ks = await orgKeys(false); }
  if (!row || !ks || ks.key.id !== row.key_id) throw new Error(CANT_OPEN_KEY);
  // never go on without the old key while a change is under way: its values would read as unreadable
  if (row.prev_key_id && ks.prev?.id !== row.prev_key_id) throw new Error("The old key can't be opened right now, so nothing was locked again. It tries again on the next round.");
  let relocked = 0;
  const unreadable: string[] = [];
  for (const v of await sealedValues()) {
    if (isBound(v.sealed) && keyIdOf(v.sealed) === ks.key.id) continue;
    const opened = await openSecret<unknown>(v.sealed);
    if (opened == null) { unreadable.push(v.kind === "site" ? `site:${v.id}` : v.id); continue; }
    const next = sealWith(opened, ks.key, org);
    const now = new Date().toISOString();
    const q = v.kind === "conn"
      ? db().from("mcp_connections").update({ secret: next, updated_at: now }).eq("id", v.id).eq("secret", v.sealed).select("id")
      : db().from("browser_sites").update({ context_sealed: next, updated_at: now }).eq("host", v.id).eq("context_sealed", v.sealed).select("host");
    const { data, error } = await q;
    if (error) throw new Error(error.message);
    if (!data?.length) continue; // changed meanwhile (a renewal, a new sign-in): the next pass looks again
    relocked++;
    if (v.kind === "conn") await logEvent(v.id, "resealed", `locked again with this business's new key ${ks.key.id}`);
  }
  return { relocked, unreadable };
}

export interface KeyChangeResult { relocked: number; left: number; unreadable: string[]; destroyed: boolean }

/** Clears the old key once nothing is left on it and the settle time has passed. Says how many values are still on it. */
async function settleOldKey(row: OrgKeyRow, unreadable: string[]): Promise<{ left: number; destroyed: boolean }> {
  if (!row.prev_key_id) return { left: 0, destroyed: false };
  // a value the old key can't open never will: it doesn't hold the old key back
  const bad = new Set(unreadable);
  const left = (await sealedValues()).filter((v) => keyIdOf(v.sealed) === row.prev_key_id && !bad.has(v.kind === "site" ? `site:${v.id}` : v.id)).length;
  if (!canDestroy(row.changed_at ?? null, left, Date.now())) return { left, destroyed: false };
  const { data, error } = await db().from("org_keys").update({ prev_key_id: null, prev_wrapped: null, prev_wrap_key_id: null, updated_at: new Date().toISOString() }).eq("prev_key_id", row.prev_key_id).select("key_id");
  if (error) throw new Error(error.message);
  orgKeyCache.delete(await orgId());
  return { left: 0, destroyed: !!data?.length };
}

/**
 * The owner's Change key: a new data key for this business, wrapped like the current one (the key service when it
 * is on), the old one kept until every value is locked again with the new one. A change already under way is carried
 * on, not started again.
 */
export async function changeOrgKey(): Promise<KeyChangeResult> {
  const org = await orgId();
  const w = wrappers().current;
  if (!w) throw new Error(VAULT_MISSING);
  let row = await readOrgKeyRow();
  if (!row) throw new Error("This business has no key yet: it gets one the first time a sign-in or key is saved.");
  if (!row.changeCols) throw new Error(KEY_CHANGE_MISSING);
  if (!row.prev_key_id) {
    // open the current key first (this may move it onto the key service), then read the row as it is now
    if (!(await unwrapRow(row, org))) throw new Error(CANT_OPEN_KEY);
    row = await readOrgKeyRow();
    if (!row || row.prev_key_id) throw new Error("The key was changed just now. Open this page again.");
    const k = newDataKey();
    const now = new Date().toISOString();
    const { data, error } = await db().from("org_keys").update({
      key_id: k.id, wrapped: await w.wrap(k, org), wrap_key_id: w.id,
      prev_key_id: row.key_id, prev_wrapped: row.wrapped, prev_wrap_key_id: row.wrap_key_id, changed_at: now, updated_at: now,
    }).eq("key_id", row.key_id).eq("wrapped", row.wrapped).is("prev_key_id", null).select("key_id");
    if (error) throw new Error(missing(error.message) ? KEY_CHANGE_MISSING : error.message);
    if (!data?.length) throw new Error("The key was changed just now. Open this page again.");
    orgKeyCache.delete(org);
    row = await readOrgKeyRow();
    if (!row) throw new Error(CANT_OPEN_KEY);
  }
  const r = await relockAll();
  const s = await settleOldKey(row, r.unreadable);
  return { ...r, ...s };
}

/**
 * The scheduler's round, as each org: a key change left half done (the owner left the page, an instance stopped)
 * carries on, and the old key is destroyed once nothing is left on it. "none" when no change is under way.
 */
export async function finishKeyChange(): Promise<"none" | "relocking" | "destroyed"> {
  const row = await readOrgKeyRow();
  if (!row?.prev_key_id) return "none";
  const r = await relockAll();
  const s = await settleOldKey(row, r.unreadable);
  return s.destroyed ? "destroyed" : "relocking";
}

/** What the Key vault card shows about this business's key: when it was made and how many values it locks. Counts only. */
export async function vaultKeyInfo(): Promise<(KeyInfo & { now: number }) | null> {
  try {
    const row = await readOrgKeyRow();
    if (!row) return null;
    const vals = await sealedValues();
    return {
      madeAt: row.changed_at ?? row.created_at ?? null, changedAt: row.changed_at ?? null,
      total: vals.length, onNew: vals.filter((v) => isBound(v.sealed) && keyIdOf(v.sealed) === row.key_id).length,
      changing: !!row.prev_key_id, now: Date.now(),
    };
  } catch { return null; }
}

/**
 * Asks the server to cancel the sign-in (RFC 7009) where it has a revoke address, then forgets it
 * here either way. Says whether the server confirmed.
 */
export const disconnectMcp = (id: McpId) => disconnectProf(builtIn(id));

async function disconnectProf(p: Prof): Promise<{ revoked: boolean; note: string | null }> {
  const id = p.id;
  const r = await row(id);
  let revoked = false, note: string | null = null;
  if (usesKey(p)) {
    // a pasted key can't be cancelled through the API; it stops working when it is rotated at the service
    const app = id === "shopify" && r?.secret ? await readSecret<KeySecret | ShopifyAppSecret>(id, r).catch(() => null) : null;
    if (app && "app" in app) {
      // the tokens are forgotten here; the install itself is removed in Shopify admin
      note = `OPERATOR no longer keeps a sign-in for ${app.app.shop}. To remove the OPERATOR app from the store too, open Shopify admin, Settings, Apps, and uninstall OPERATOR.`;
      await logEvent(id, "revoke_failed", note);
    } else if (r?.secret) {
      note = `${p.name} keys can't be cancelled from here. To make this one stop working too, rotate it (or uninstall the app) in ${p.name}'s settings.`;
      await logEvent(id, "revoke_failed", note);
    }
    const { error } = await db().from("mcp_connections").delete().eq("id", id);
    if (error) throw new Error(error.message);
    await logEvent(id, "disconnected");
    return { revoked, note };
  }
  if (p.kind === "github") {
    // nothing to cancel: no person's token was kept, and installation tokens run out within the hour
    if (r?.secret) {
      note = "OPERATOR keeps no GitHub sign-in, so nothing is left here. To remove the OPERATOR app from GitHub too, uninstall it in GitHub: Settings, Applications (or your organization's Settings, GitHub Apps).";
      await logEvent(id, "revoke_failed", note);
    }
    const { error } = await db().from("mcp_connections").delete().eq("id", id);
    if (error) throw new Error(error.message);
    await logEvent(id, "disconnected");
    return { revoked, note };
  }
  const s = r ? await readSecret(id, r).catch(() => null) : null;
  if (s) {
    let endpoint = s.revocationEndpoint ?? null;
    if (!endpoint && signsInOwnPage(p)) { try { endpoint = (await discover(p.url, p.kind === "custom")).revocation_endpoint ?? null; } catch { endpoint = null; } }
    const secrets = [s.tokens.accessToken, s.tokens.refreshToken, s.clientSecret];
    if (!endpoint) note = `${p.name} has no revoke address, so remove the app in its own settings too.`;
    else {
      try {
        if (p.kind === "custom") await assertPublic(endpoint);
        const tries = [
          ...(s.tokens.refreshToken ? [{ token: s.tokens.refreshToken, token_type_hint: "refresh_token" }] : []),
          { token: s.tokens.accessToken, token_type_hint: "access_token" },
        ];
        // Google: cancelling the refresh token cancels its access tokens too, and takes only the token
        const res = p.kind === "google"
          ? [await fetchJson(endpoint, { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" }, body: new URLSearchParams({ token: tries[0].token }) })]
          : p.kind === "intuit" ? [await intuitRevoke(tries[0].token)]
          : p.kind === "square" ? [await squareRevoke(s.tokens.accessToken)]
          : p.kind === "tiktok" ? [await tiktokRevoke(s.tokens.accessToken)]
          : await Promise.all(tries.map((t) => tokenRequest(endpoint!, s.clientId, s.clientSecret, t)));
        revoked = res.every((x) => x.ok);
        if (!revoked) note = scrubSecrets(`${p.name} didn't confirm the cancel (${res.map((x) => x.status).join(", ")}). Remove the app in its own settings too.`, secrets);
      } catch (e) {
        note = scrubSecrets(`${p.name} couldn't be reached to cancel the sign-in (${e instanceof Error ? e.message : String(e)}). Remove the app in its own settings too.`, secrets);
      }
    }
    await logEvent(id, revoked ? "revoked" : "revoke_failed", note ?? undefined, secrets);
  }
  const { error } = await db().from("mcp_connections").delete().eq("id", id);
  if (error) throw new Error(error.message);
  await logEvent(id, "disconnected");
  return { revoked, note };
}

// ---- HTTP helpers.

/**
 * Discovery documents may redirect; anything carrying a code, token or client secret may not
 * (`redirect: "error"`), so a sign-in value only ever goes to the address code chose.
 */
async function fetchJson(url: string, init: RequestInit = {}): Promise<{ ok: boolean; status: number; json: unknown; text: string }> {
  const res = await fetch(url, { redirect: "error", ...init, cache: "no-store", signal: AbortSignal.timeout(TIMEOUT_MS) });
  const text = await res.text();
  let json: unknown = null;
  try { json = JSON.parse(text); } catch { /* not JSON */ }
  return { ok: res.ok, status: res.status, json, text };
}

/**
 * A custom server's host (or any address its sign-in details name) must resolve only to public
 * addresses, checked right before each request, so an address can't reach inside our hosting.
 */
async function assertPublic(url: string): Promise<void> {
  const c = checkAddress(url);
  if ("problem" in c) throw new Error(`${url.slice(0, 80)} can't be called: ${c.problem}`);
  const host = new URL(c.url).hostname;
  let addrs: { address: string }[];
  try { addrs = await lookup(host, { all: true, verbatim: true }); } catch { throw new Error(`couldn't find ${host}`); }
  if (!addrs.length || addrs.some((a) => !isPublicIp(a.address))) throw new Error(`${host} points at a private address, so it isn't called`);
}

/** `strict` (custom servers): no redirects, and every address is checked before it is fetched. */
async function firstJson(urls: string[], strict = false): Promise<unknown> {
  for (const u of urls) {
    try {
      if (strict) await assertPublic(u);
      const r = await fetchJson(u, { redirect: strict ? "error" : "follow", headers: { Accept: "application/json" } });
      if (r.ok && r.json) return r.json;
    } catch { /* try the next */ }
  }
  return null;
}

/**
 * The server's sign-in details: from its protected-resource document, else its own origin. For a
 * custom server (`strict`) every address the details name must be a public https host too.
 */
async function discover(serverUrl: string, strict = false): Promise<AuthServer> {
  const d = discoveryUrls(serverUrl);
  const pr = await firstJson(d.resource, strict) as { authorization_servers?: unknown } | null;
  const issuers = Array.isArray(pr?.authorization_servers) ? (pr!.authorization_servers as unknown[]).filter((x): x is string => typeof x === "string" && /^https:\/\//.test(x) && (!strict || "url" in checkAddress(x))) : [];
  for (const issuer of [...issuers, new URL(serverUrl).origin]) {
    const a = readAuthServer(await firstJson(d.authServer(issuer), strict));
    if (!a) continue;
    if (strict) {
      const named = [a.authorization_endpoint, a.token_endpoint, a.registration_endpoint, a.revocation_endpoint].filter((x): x is string => !!x);
      const bad = named.find((x) => "problem" in checkAddress(x));
      if (bad) throw new Error(`the server's sign-in details point at an address that can't be used (${bad.slice(0, 80)})`);
    }
    return a;
  }
  throw new Error("couldn't find the server's sign-in details");
}

const b64url = (b: Buffer) => b.toString("base64url");

/** What the browser keeps (sealed, in a short-lived cookie) between leaving for the sign-in page and coming back. */
interface Pending { id: string; state: string; verifier: string; clientId: string; clientSecret: string | null; tokenEndpoint: string; revocationEndpoint: string | null; redirectUri: string; at: number }
export const PENDING_COOKIE = "cr_mcp_pending";
export const PENDING_MINUTES = 10;

/** Registers the Control Room with the server and returns where to send the owner, plus the sealed pending state. */
export async function startConnect(id: string, redirectUri: string): Promise<{ url: string; pending: string }> {
  const prof = await profOf(id);
  if (usesKey(prof)) throw new Error(`${prof.name} is connected by pasting its key on Connections.`);
  if (!keys().current) throw new Error(VAULT_MISSING);
  const verifier = b64url(randomBytes(32));
  const challenge = b64url(createHash("sha256").update(verifier).digest());
  const state = b64url(randomBytes(18));
  if (prof.kind === "google") {
    // our own Google OAuth client: its secret stays in Vercel and is never put in the cookie or the vault
    if (!env.gmailClientId || !env.gmailClientSecret) throw new Error("set GMAIL_CLIENT_ID and GMAIL_CLIENT_SECRET in Vercel (the business's Google OAuth client) first");
    const url = authorizeUrl(GOOGLE_AUTH, { clientId: env.gmailClientId, redirectUri, challenge, state, scope: prof.scopes.join(" "), extra: { access_type: "offline", prompt: "consent", include_granted_scopes: "false" } });
    const p: Pending = { id, state, verifier, clientId: env.gmailClientId, clientSecret: null, tokenEndpoint: GOOGLE_AUTH.token_endpoint, revocationEndpoint: GOOGLE_AUTH.revocation_endpoint ?? null, redirectUri, at: Date.now() };
    return { url, pending: seal(p) };
  }
  if (prof.kind === "meta") {
    // OPERATOR's Meta app: its secret stays in Vercel and is never put in the cookie or the vault
    if (!env.metaAppId || !env.metaAppSecret) throw new Error("set META_APP_ID and META_APP_SECRET in Vercel (OPERATOR's Meta app) first");
    // Facebook Login for Business names the permissions by a configuration on the app (one per profile);
    // without one, the classic scope. Either way the grant is checked against the profile after.
    const config = id === "meta" ? env.metaConfigRead : env.metaConfigPauses;
    const url = authorizeUrl(META_AUTH, { clientId: env.metaAppId, redirectUri, challenge, state, ...(config ? { extra: { config_id: config } } : { scope: prof.scopes.join(","), extra: { auth_type: "rerequest" } }) });
    const p: Pending = { id, state, verifier, clientId: env.metaAppId, clientSecret: null, tokenEndpoint: META_AUTH.token_endpoint, revocationEndpoint: null, redirectUri, at: Date.now() };
    return { url, pending: seal(p) };
  }
  if (prof.kind === "intuit") {
    // the app's own Intuit OAuth client, like Google's: the secret stays in Vercel, never in the cookie or the vault
    if (!env.quickbooksClientId || !env.quickbooksClientSecret) throw new Error("set QUICKBOOKS_CLIENT_ID and QUICKBOOKS_CLIENT_SECRET in Vercel (the app's Intuit OAuth client) first");
    const url = authorizeUrl(INTUIT_AUTH, { clientId: env.quickbooksClientId, redirectUri, challenge, state, scope: prof.scopes.join(" ") });
    const p: Pending = { id, state, verifier, clientId: env.quickbooksClientId, clientSecret: null, tokenEndpoint: INTUIT_AUTH.token_endpoint, revocationEndpoint: INTUIT_AUTH.revocation_endpoint ?? null, redirectUri, at: Date.now() };
    return { url, pending: seal(p) };
  }
  if (prof.kind === "square") {
    // the app's own Square application, like Intuit's: the secret stays in Vercel, never in the cookie or the vault.
    // Square's code flow with a secret takes no PKCE, so the state is the check.
    if (!env.squareClientId || !env.squareClientSecret) throw new Error("set SQUARE_CLIENT_ID and SQUARE_CLIENT_SECRET in Vercel (the app's Square application) first");
    const a = squareAuth(squareHost());
    const url = squareAuthorizeUrl(squareHost(), { clientId: env.squareClientId, redirectUri, state });
    const p: Pending = { id, state, verifier, clientId: env.squareClientId, clientSecret: null, tokenEndpoint: a.token_endpoint, revocationEndpoint: a.revocation_endpoint, redirectUri, at: Date.now() };
    return { url, pending: seal(p) };
  }
  if (prof.kind === "instagram") {
    // the Instagram product of OPERATOR's Meta app: its secret stays in Vercel, never in the cookie or the vault.
    // Business Login for Instagram takes no PKCE, so the state is the check.
    if (!env.instagramAppId || !env.instagramAppSecret) throw new Error("set INSTAGRAM_APP_ID and INSTAGRAM_APP_SECRET in Vercel (the Instagram product of OPERATOR's Meta app) first");
    const url = igAuthorizeUrl({ clientId: env.instagramAppId, redirectUri, state, scopes: prof.scopes });
    const p: Pending = { id, state, verifier, clientId: env.instagramAppId, clientSecret: null, tokenEndpoint: IG_AUTH.token_endpoint, revocationEndpoint: null, redirectUri, at: Date.now() };
    return { url, pending: seal(p) };
  }
  if (prof.kind === "tiktok") {
    // OPERATOR's TikTok developer app: its secret stays in Vercel. Login Kit on the web takes no PKCE, so the state is the check.
    if (!env.tiktokClientKey || !env.tiktokClientSecret) throw new Error("set TIKTOK_CLIENT_KEY and TIKTOK_CLIENT_SECRET in Vercel (OPERATOR's TikTok developer app) first");
    const url = ttAuthorizeUrl({ clientKey: env.tiktokClientKey, redirectUri, state, scopes: prof.scopes });
    const p: Pending = { id, state, verifier, clientId: env.tiktokClientKey, clientSecret: null, tokenEndpoint: TT_AUTH.token_endpoint, revocationEndpoint: TT_AUTH.revocation_endpoint, redirectUri, at: Date.now() };
    return { url, pending: seal(p) };
  }
  if (prof.kind === "github") {
    // OPERATOR's GitHub App: its secret stays in Vercel. The sign-in only lists the installs this person can reach.
    githubApp();
    if (!env.githubAppClientId || !env.githubAppClientSecret) throw new Error("set GITHUB_APP_CLIENT_ID and GITHUB_APP_CLIENT_SECRET in Vercel (OPERATOR's GitHub App) first");
    const url = authorizeUrl(GITHUB_AUTH, { clientId: env.githubAppClientId, redirectUri, challenge, state });
    const p: Pending = { id, state, verifier, clientId: env.githubAppClientId, clientSecret: null, tokenEndpoint: GITHUB_AUTH.token_endpoint, revocationEndpoint: null, redirectUri, at: Date.now() };
    return { url, pending: seal(p) };
  }
  const custom = prof.kind === "custom";
  const a = await discover(prof.url, custom);
  // a custom server: only the scopes the owner ticked, or none at all; never the server's whole list
  const scope = custom ? (prof.scopes.length ? prof.scopes.join(" ") : undefined) : pickScopes(prof.scopes, a.scopes_supported).scope;
  if (!a.registration_endpoint) throw new Error("the server doesn't let apps register themselves, so it can't be connected this way. Try adding it with a key instead");
  if (custom) await assertPublic(a.registration_endpoint);
  const reg = await fetchJson(a.registration_endpoint, {
    method: "POST", headers: { "Content-Type": "application/json", Accept: "application/json" },
    body: JSON.stringify({ client_name: CLIENT_NAME, redirect_uris: [redirectUri], grant_types: ["authorization_code", "refresh_token"], response_types: ["code"], token_endpoint_auth_method: "none" }),
  });
  const client = (reg.json ?? {}) as { client_id?: string; client_secret?: string };
  if (!reg.ok || !client.client_id) throw new Error(`the server didn't register the app (${reg.status}): ${scrubSecrets(reg.text).slice(0, 160)}`);
  const url = authorizeUrl(a, { clientId: client.client_id, redirectUri, challenge, state, resource: resourceOf(prof.url), scope });
  const p: Pending = { id, state, verifier, clientId: client.client_id, clientSecret: client.client_secret ?? null, tokenEndpoint: a.token_endpoint, revocationEndpoint: a.revocation_endpoint ?? null, redirectUri, at: Date.now() };
  return { url, pending: seal(p) };
}

/** The client secret for a token request: Google's, Meta's and Intuit's live only in Vercel (GMAIL_CLIENT_SECRET, META_APP_SECRET, QUICKBOOKS_CLIENT_SECRET). */
const clientSecretOf = (p: Prof, stored: string | null) => (p.kind === "google" ? env.gmailClientSecret ?? null : p.kind === "meta" ? env.metaAppSecret ?? null : p.kind === "intuit" ? env.quickbooksClientSecret ?? null : p.kind === "square" ? env.squareClientSecret ?? null : p.kind === "github" ? env.githubAppClientSecret ?? null : p.kind === "instagram" ? env.instagramAppSecret ?? null : p.kind === "tiktok" ? env.tiktokClientSecret ?? null : stored);
/** RFC 8707 resource: servers that sign in on their own page only (Google doesn't take it). The token is for that address alone. */
const resourceFor = (p: Prof): Record<string, string> => (signsInOwnPage(p) ? { resource: resourceOf(p.url) } : {});

/** Intuit's revoke: JSON with the app's client id and secret as Basic auth. Cancelling the refresh token cancels its access tokens too. */
async function intuitRevoke(token: string) {
  if (!env.quickbooksClientId || !env.quickbooksClientSecret) return { ok: false, status: 0, json: null, text: "" };
  const basic = Buffer.from(`${env.quickbooksClientId}:${env.quickbooksClientSecret}`).toString("base64");
  return fetchJson(INTUIT_AUTH.revocation_endpoint!, { method: "POST", headers: { Authorization: `Basic ${basic}`, "Content-Type": "application/json", Accept: "application/json" }, body: JSON.stringify({ token }) });
}

const squareHost = () => (env.squareSandbox ? SQUARE_SANDBOX_HOST : SQUARE_HOST);

/**
 * Square's revoke: JSON with the app's secret as `Client` auth. It ends every sign-in this business gave
 * the app, which is why Square has one sign-in, not one for reads and one for drafts.
 */
async function squareRevoke(accessToken: string) {
  if (!env.squareClientId || !env.squareClientSecret) return { ok: false, status: 0, json: null, text: "" };
  return fetchJson(squareAuth(squareHost()).revocation_endpoint, { method: "POST", headers: { Authorization: `Client ${env.squareClientSecret}`, "Content-Type": "application/json", Accept: "application/json" }, body: JSON.stringify({ client_id: env.squareClientId, access_token: accessToken }) });
}

/** TikTok's token requests: a form with the app's id as client_key (not client_id) and its secret. */
async function tiktokTokenRequest(form: Record<string, string>) {
  return fetchJson(TT_AUTH.token_endpoint, { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded", Accept: "application/json" }, body: new URLSearchParams({ ...form, client_key: env.tiktokClientKey ?? "", client_secret: env.tiktokClientSecret ?? "" }) });
}
/** TikTok's revoke: ends this sign-in's tokens. */
async function tiktokRevoke(accessToken: string) {
  if (!env.tiktokClientKey || !env.tiktokClientSecret) return { ok: false, status: 0, json: null, text: "" };
  return fetchJson(TT_AUTH.revocation_endpoint, { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded", Accept: "application/json" }, body: new URLSearchParams({ client_key: env.tiktokClientKey, client_secret: env.tiktokClientSecret, token: accessToken }) });
}
/** Instagram's long sign-in, renewed in place (it has no refresh token): GET on its fixed address. */
async function instagramLong(kind: "exchange" | "refresh", token: string) {
  const u = new URL(kind === "exchange" ? IG_AUTH.exchange : IG_AUTH.refresh);
  u.searchParams.set("grant_type", kind === "exchange" ? "ig_exchange_token" : "ig_refresh_token");
  if (kind === "exchange") u.searchParams.set("client_secret", env.instagramAppSecret ?? "");
  u.searchParams.set("access_token", token);
  return fetchJson(u.toString(), { method: "GET", headers: { Accept: "application/json" } });
}

/** A token request. Square's endpoint takes JSON (`json`); the others take a form. */
async function tokenRequest(endpoint: string, clientId: string, clientSecret: string | null, form: Record<string, string>, json = false) {
  const fields = { ...form, client_id: clientId, ...(clientSecret ? { client_secret: clientSecret } : {}) };
  if (json) return fetchJson(endpoint, { method: "POST", headers: { "Content-Type": "application/json", Accept: "application/json" }, body: JSON.stringify(fields) });
  return fetchJson(endpoint, { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded", Accept: "application/json" }, body: new URLSearchParams(fields) });
}

/** A token reply as Tokens: Square names when it runs out (`expires_at`), the others how long it lasts. */
const tokensOf = (p: Prof, j: unknown, now: number, keepRefresh: string | null = null) => {
  if (p.kind !== "square") return readTokens(j, now, keepRefresh);
  const secs = squareExpiresIn(j, now);
  return readTokens(secs == null ? j : { ...(j as object), expires_in: secs }, now, keepRefresh);
};

/** Back from the sign-in page: checks the state, trades the code for a token and keeps it. */
export async function finishConnect(id: string, sealedPending: string | undefined, q: { code?: string | null; state?: string | null; error?: string | null; realmId?: string | null }): Promise<{ next?: string } | void> {
  if (q.error) throw new Error(`the sign-in was not finished (${q.error.slice(0, 80)})`);
  const p = sealedPending ? open<Pending>(sealedPending) : null;
  if (!p || p.id !== id || Date.now() - p.at > PENDING_MINUTES * 60_000) throw new Error("the sign-in took too long or was started elsewhere. Tap Connect again.");
  if (!q.code || !q.state || q.state !== p.state) throw new Error("the sign-in didn't match the one started here. Tap Connect again.");
  const prof = await profOf(id);
  const secret = clientSecretOf(prof, p.clientSecret);
  if (prof.kind === "custom") await assertPublic(p.tokenEndpoint);
  if (prof.kind === "instagram") {
    // a short sign-in, held to the profile's permissions, traded at once for Instagram's long one (about 60 days,
    // renewed in place before it runs out). Not kept when anything is off; there is no revoke address to call.
    const r = await tokenRequest(p.tokenEndpoint, p.clientId, secret, { grant_type: "authorization_code", code: igCode(q.code), redirect_uri: p.redirectUri });
    const short = r.ok ? readIgShortToken(r.json) : null;
    if (!short) throw new Error(`Instagram didn't hand over a sign-in (${r.status}): ${scrubSecrets(r.text, [q.code, secret]).slice(0, 160)}`);
    const long = await instagramLong("exchange", short.accessToken);
    const lt = long.ok ? readTokens(long.json, Date.now()) : null;
    const secrets = [short.accessToken, lt?.accessToken, secret];
    let who: OwnWho;
    const problem = !lt ? `Instagram didn't hand over a long sign-in (${long.status})` : igPermissionProblem(short.permissions, prof.scopes);
    if (problem) who = { problem };
    else { try { who = await OWN_SIGN_IN.instagram!.who(lt!.accessToken); } catch (e) { who = { problem: scrubSecrets(e instanceof Error ? e.message : String(e), secrets) }; } }
    if ("problem" in who) { await logEvent(id, "refused", who.problem, secrets); throw new Error(`${who.problem}, so it wasn't kept. Tap Connect again.`); }
    await store(id, { clientId: p.clientId, clientSecret: null, tokenEndpoint: p.tokenEndpoint, revocationEndpoint: null, tokens: lt! });
    await db().from("mcp_connections").update({ settings: who.settings }).eq("id", id);
    await logEvent(id, "connected", who.label, secrets);
    return;
  }
  if (prof.kind === "tiktok") {
    // exactly the profile's scopes and a refresh token, or it is cancelled at TikTok and not kept
    const r = await tiktokTokenRequest({ grant_type: "authorization_code", code: q.code, redirect_uri: p.redirectUri });
    const tokens = r.ok ? readTokens(r.json, Date.now()) : null;
    if (!tokens) throw new Error(`TikTok didn't hand over a sign-in (${r.status}): ${scrubSecrets(r.text, [q.code, secret]).slice(0, 160)}`);
    const secrets = [tokens.accessToken, tokens.refreshToken, secret];
    let who: OwnWho;
    const problem = scopeProblem(ttGrantedScopes(r.json), prof.scopes) ?? (tokens.refreshToken ? null : "TikTok didn't hand over a refresh token");
    if (problem) who = { problem };
    else { try { who = await OWN_SIGN_IN.tiktok!.who(tokens.accessToken); } catch (e) { who = { problem: scrubSecrets(e instanceof Error ? e.message : String(e), secrets) }; } }
    if ("problem" in who) {
      await tiktokRevoke(tokens.accessToken).catch(() => undefined);
      await logEvent(id, "refused", who.problem, secrets);
      throw new Error(`${who.problem}, so it was cancelled. Tap Connect again.`);
    }
    await store(id, { clientId: p.clientId, clientSecret: null, tokenEndpoint: p.tokenEndpoint, revocationEndpoint: p.revocationEndpoint, tokens });
    await db().from("mcp_connections").update({ settings: who.settings }).eq("id", id);
    await logEvent(id, "connected", who.label, secrets);
    return;
  }
  const sq = prof.kind === "square";
  const r = await tokenRequest(p.tokenEndpoint, p.clientId, secret, { grant_type: "authorization_code", code: q.code, redirect_uri: p.redirectUri, ...(sq ? {} : { code_verifier: p.verifier }), ...resourceFor(prof) }, sq);
  const tokens = r.ok ? tokensOf(prof, r.json, Date.now()) : null;
  if (!tokens) throw new Error(`the server didn't hand over a token (${r.status}): ${scrubSecrets(r.text, [q.code, secret, p.verifier]).slice(0, 160)}`);
  if (prof.kind === "github") {
    // the person's token lists the App's installs they can reach (each held to read only), then is cancelled
    // at GitHub either way: only the installs are kept, so an install id is never taken from a URL
    const secrets = [tokens.accessToken, tokens.refreshToken, secret];
    let found: Awaited<ReturnType<typeof githubInstallations>>;
    try { found = await githubInstallations(tokens.accessToken); } catch (e) { found = { problem: scrubSecrets(e instanceof Error ? e.message : String(e), secrets) }; }
    await githubRevokeUserToken(p.clientId, secret ?? "", tokens.accessToken).catch(() => false);
    // not installed yet: on to GitHub's install page; the App's Setup URL brings the owner back to Connect.
    // Nothing is logged: it is a step of connecting, not a refusal, and nothing is paused
    if ("problem" in found && found.problem === NO_INSTALL && slugOk(env.githubAppSlug)) return { next: installUrl(env.githubAppSlug) };
    if ("problem" in found) {
      await logEvent(id, "refused", found.problem, secrets);
      throw new Error(`${found.problem}. Tap Connect again.`);
    }
    // repos already turned on stay on while their account is still installed
    const before = await row(id).catch(() => null);
    const accounts = found.installations.map((i) => i.account);
    const kept = readRepos(before?.settings?.repos).filter((r) => accounts.some((a) => a.toLowerCase() === r.split("/")[0].toLowerCase()));
    await store(id, { installations: found.installations } satisfies GitHubSecret);
    await db().from("mcp_connections").update({ settings: { accounts: accounts.join(", "), ...(kept.length ? { repos: writeRepos(kept) } : {}) } }).eq("id", id);
    await logEvent(id, "connected", `installed on ${accounts.join(", ")}`, secrets);
    return;
  }
  if (prof.kind === "google") {
    // exactly the profile's scope, or the sign-in is cancelled at Google and not kept
    const secrets = [tokens.accessToken, tokens.refreshToken, secret];
    const problem = scopeProblem(grantedScopes(r.json), prof.scopes) ?? (tokens.refreshToken ? null : "Google didn't hand over a refresh token");
    const g = OWN_SIGN_IN[id as McpId];
    let who: OwnWho | null = null;
    if (!problem && g) { try { who = await g.who(tokens.accessToken); } catch (e) { who = null; await logEvent(id, "refused", `couldn't read whose sign-in this is: ${e instanceof Error ? e.message : String(e)}`, secrets); } }
    if (problem || !who || "problem" in who) {
      await fetchJson(GOOGLE_AUTH.revocation_endpoint!, { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" }, body: new URLSearchParams({ token: tokens.refreshToken ?? tokens.accessToken }) }).catch(() => undefined);
      const why = problem ?? (who && "problem" in who ? who.problem : `${prof.name} didn't say whose sign-in this is`);
      await logEvent(id, "refused", why, secrets);
      throw new Error(`${why}, so it was cancelled. Tap Connect again.`);
    }
    await store(id, { clientId: p.clientId, clientSecret: null, tokenEndpoint: p.tokenEndpoint, revocationEndpoint: p.revocationEndpoint, tokens });
    await db().from("mcp_connections").update({ settings: who.settings }).eq("id", id);
    await logEvent(id, "connected", who.label, secrets);
    return;
  }
  if (prof.kind === "intuit") {
    // Intuit's token reply names no scope (we asked for the profile's one) but the redirect must name the
    // company it was granted for; its name is read with the new token. Otherwise cancelled at Intuit, not kept.
    const secrets = [tokens.accessToken, tokens.refreshToken, secret];
    const problem = !realmOk(q.realmId) ? "Intuit didn't say which QuickBooks company this is" : tokens.refreshToken ? null : "Intuit didn't hand over a refresh token";
    const g = OWN_SIGN_IN[id as McpId];
    let who: OwnWho | null = null;
    if (!problem && g) { try { who = await g.who(tokens.accessToken, { realmId: q.realmId ?? null }); } catch (e) { who = null; await logEvent(id, "refused", `couldn't read whose sign-in this is: ${e instanceof Error ? e.message : String(e)}`, secrets); } }
    if (problem || !who || "problem" in who) {
      await intuitRevoke(tokens.refreshToken ?? tokens.accessToken).catch(() => undefined);
      const why = problem ?? (who && "problem" in who ? who.problem : `${prof.name} didn't say whose sign-in this is`);
      await logEvent(id, "refused", why, secrets);
      throw new Error(`${why}, so it was cancelled. Tap Connect again.`);
    }
    await store(id, { clientId: p.clientId, clientSecret: null, tokenEndpoint: p.tokenEndpoint, revocationEndpoint: p.revocationEndpoint, tokens });
    await db().from("mcp_connections").update({ settings: who.settings }).eq("id", id);
    await logEvent(id, "connected", who.label, secrets);
    return;
  }
  if (prof.kind === "square") {
    // the business and the sign-in's scopes are read with the new token: exactly the profile's scopes and a
    // refresh token, or it is cancelled at Square and not kept
    const secrets = [tokens.accessToken, tokens.refreshToken, secret];
    let who: OwnWho;
    try {
      who = tokens.refreshToken ? await OWN_SIGN_IN.square!.who(tokens.accessToken) : { problem: "Square didn't hand over a refresh token" };
    } catch (e) { who = { problem: scrubSecrets(e instanceof Error ? e.message : String(e), secrets) }; }
    if ("problem" in who) {
      await squareRevoke(tokens.accessToken).catch(() => undefined);
      await logEvent(id, "refused", who.problem, secrets);
      throw new Error(`${who.problem}, so it was cancelled. Tap Connect again.`);
    }
    await store(id, { clientId: p.clientId, clientSecret: null, tokenEndpoint: p.tokenEndpoint, revocationEndpoint: p.revocationEndpoint, tokens });
    await db().from("mcp_connections").update({ settings: who.settings }).eq("id", id);
    await logEvent(id, "connected", who.label, secrets);
    return;
  }
  if (prof.kind === "meta") {
    // a short sign-in is traded at once for Meta's long one (about 60 days, with no refresh token: when
    // it runs out the sign-in pauses until the owner signs in again), then held to the profile exactly
    const long = await tokenRequest(p.tokenEndpoint, p.clientId, secret, { grant_type: "fb_exchange_token", fb_exchange_token: tokens.accessToken });
    const lt = long.ok ? readTokens(long.json, Date.now()) : null;
    const secrets = [tokens.accessToken, lt?.accessToken, secret];
    if (!lt) { await logEvent(id, "refused", `Meta didn't hand over a long sign-in (${long.status})`, secrets); throw new Error(`Meta didn't hand over a long sign-in (${long.status}). Tap Connect again.`); }
    let who: OwnWho;
    const before = id === "meta" ? (await row(id).catch(() => null))?.settings?.[PICKED_SETTING] : undefined;
    try { who = await metaWho(id as McpId, lt.accessToken, before); } catch (e) { who = { problem: scrubSecrets(e instanceof Error ? e.message : String(e), secrets) }; }
    if ("problem" in who) {
      // not kept. Nothing is cancelled at Meta: a cancel takes the whole app from this person, other sign-in included
      await logEvent(id, "refused", who.problem, secrets);
      throw new Error(`${who.problem}, so it wasn't kept. Tap Connect again.`);
    }
    await store(id, { clientId: p.clientId, clientSecret: null, tokenEndpoint: p.tokenEndpoint, revocationEndpoint: null, tokens: lt });
    await db().from("mcp_connections").update({ settings: who.settings }).eq("id", id);
    await logEvent(id, "connected", who.label, secrets);
    return;
  }
  await store(id, { clientId: p.clientId, clientSecret: p.clientSecret, tokenEndpoint: p.tokenEndpoint, revocationEndpoint: p.revocationEndpoint, tokens });
  await logEvent(id, "connected", undefined, [tokens.accessToken, tokens.refreshToken]);
  // a custom server: read its tools (all off). Tools already on are checked, never accepted by signing in.
  if (prof.kind === "custom") { try { await checkCustomServer(id); } catch { /* shown on its page */ } return; }
  // signing in accepts the server's tools as they are now; a tool the profile needs that's gone is off
  try { await toolCheck(id as McpId, true); } catch { /* unreachable now: the first call checks */ }
}

/** A token good for at least a minute, refreshed (and kept) when it's about to run out. */
async function accessToken(p: Prof, o: { evenIfPaused?: boolean } = {}): Promise<{ token: string; secrets: (string | null)[]; row: Row }> {
  const { id, name } = p;
  if (p.kind === "token") throw new Error(`${name} runs on our own server with a pasted key: use callLocalTool.`);
  const r = await row(id);
  if (r?.paused_at && !o.evenIfPaused) throw new Error(`${name} is paused: ${r.last_error ?? "its sign-in stopped working"}. ${usesKey(p) ? "Paste a new key" : "Tap Sign in again"} on Connections.`);
  if (usesKey(p)) {
    // a custom server's pasted key, sent as a bearer token to that server's address only
    const k = r ? await readSecret<KeySecret>(id, r) : null;
    if (!k?.key) throw new Error(r?.secret ? `${name}'s key can't be unlocked with MCP_SECRET_KEY or MCP_SECRET_KEY_OLD. Paste it again on Connections.` : `${name} isn't connected. Paste its key on Connections.`);
    return { token: k.key, secrets: [k.key], row: r! };
  }
  const s = r ? await readSecret(id, r) : null;
  if (!s) throw new Error(r?.secret ? `${name}'s sign-in can't be unlocked with MCP_SECRET_KEY or MCP_SECRET_KEY_OLD. Tap Sign in again on Connections.` : `${name} isn't connected. Tap Connect on Connections.`);
  const clientSecret = clientSecretOf(p, s.clientSecret);
  const secrets = [s.tokens.accessToken, s.tokens.refreshToken, clientSecret];
  if (p.kind === "instagram" && igShouldRenew(s.tokens.expiresAt, Date.now())) {
    // Instagram renews the long sign-in itself in its last days; if that fails while it still works, it is used as is
    const t = await instagramLong("refresh", s.tokens.accessToken).catch(() => null);
    const tokens = t?.ok ? readTokens(t.json, Date.now()) : null;
    if (tokens) {
      const { error } = await db().from("mcp_connections").update({ secret: await sealSecret({ ...s, tokens }), last_error: null, updated_at: new Date().toISOString() }).eq("id", id);
      if (error) throw new Error(error.message);
      await logEvent(id, "refreshed");
      return { token: tokens.accessToken, secrets: [tokens.accessToken, ...secrets], row: r! };
    }
    await logEvent(id, "refresh_failed", `${name}'s sign-in couldn't be renewed yet (${t?.status ?? 0}); it still works until it runs out`, secrets);
  }
  if (!needsRefresh(s.tokens, Date.now())) return { token: s.tokens.accessToken, secrets, row: r! };
  if (!s.tokens.refreshToken) { await pause(id, `${name}'s sign-in ran out`, "refresh_failed", secrets); throw new Error(`${name}'s sign-in ran out. Tap Sign in again on Connections.`); }
  // one renewal at a time per sign-in on this instance; renew() also holds a lease on the row across instances
  const key = `${await orgId()}:${id}`;
  let pending = renewing.get(key);
  if (!pending) { pending = renew(p, r!, s, o).finally(() => renewing.delete(key)); renewing.set(key, pending); }
  return pending;
}

type Got = { token: string; secrets: (string | null)[]; row: Row };
const renewing = new Map<string, Promise<Got>>();
const nap = (ms: number) => new Promise((ok) => setTimeout(ok, ms));

/**
 * Renews an expiring sign-in, one worker at a time (decided 2026-12-18). Hosted sign-in servers may hand out a new
 * refresh token on every renewal and keep only the newest good, so two renewals at once could leave a dead one saved.
 * The worker first takes a short lease on the row (only if nobody wrote the row since it read it); the others wait and
 * use the token it saves. Only a sign-in the server refused pauses the connection; a busy server is tried again later.
 */
async function renew(p: Prof, r0: Row, s0: Secret, o: { evenIfPaused?: boolean }): Promise<Got> {
  const { id, name } = p;
  const deadline = Date.now() + RENEW_WAIT_MS;
  let r = r0, s = s0;
  for (;;) {
    const clientSecret = clientSecretOf(p, s.clientSecret);
    if (!needsRefresh(s.tokens, Date.now())) return { token: s.tokens.accessToken, secrets: [s.tokens.accessToken, s.tokens.refreshToken, clientSecret], row: r };
    if (!leaseHeld(s.renewing, Date.now())) {
      // the lease is taken only if nobody wrote the row since it was read (updated_at moves on every write)
      const q = db().from("mcp_connections").update({ secret: await sealSecret({ ...s, renewing: Date.now() + RENEW_LEASE_MS }), updated_at: new Date().toISOString() }).eq("id", id);
      const { data } = await (r.updated_at ? q.eq("updated_at", r.updated_at) : q.is("updated_at", null)).select("id").maybeSingle();
      if (data) return renewHeld(p, s, clientSecret);
    }
    if (Date.now() > deadline) throw new Error(`${name}'s sign-in is being renewed by another run. Try again in a minute.`);
    await nap(400 + Math.floor(Math.random() * 300));
    const next = await row(id);
    if (next?.paused_at && !o.evenIfPaused) throw new Error(`${name} is paused: ${next.last_error ?? "its sign-in stopped working"}. Tap Sign in again on Connections.`);
    const opened = next ? await readSecret(id, next) : null;
    if (!next || !opened) throw new Error(`${name} isn't connected. Tap Connect on Connections.`);
    r = next; s = opened;
  }
}

/** The renewal itself, with this worker holding the lease. Saves the new tokens and lets the lease go. */
async function renewHeld(p: Prof, s: Secret, clientSecret: string | null): Promise<Got> {
  const { id, name } = p;
  const secrets = [s.tokens.accessToken, s.tokens.refreshToken, clientSecret];
  const release = async () => { await db().from("mcp_connections").update({ secret: await sealSecret({ ...s, renewing: undefined }), updated_at: new Date().toISOString() }).eq("id", id); };
  if (p.kind === "custom") await assertPublic(s.tokenEndpoint);
  let t: Awaited<ReturnType<typeof tokenRequest>> | null = null;
  try {
    const form: Record<string, string> = { grant_type: "refresh_token", refresh_token: s.tokens.refreshToken!, ...resourceFor(p) };
    // TikTok names the app client_key, not client_id
    t = p.kind === "tiktok" ? await tiktokTokenRequest(form) : await tokenRequest(s.tokenEndpoint, s.clientId, clientSecret, form, p.kind === "square");
  } catch { t = null; }
  // a new refresh token replaces the old one at once; the old one is kept only when none is sent
  const tokens = t?.ok ? tokensOf(p, t.json, Date.now(), s.tokens.refreshToken) : null;
  if (!tokens) {
    const f = renewFailure(t?.status ?? 0, t?.json ?? null);
    const e = `${name}'s sign-in couldn't be renewed (${f.why})`;
    if (!f.pause) { await release(); throw new Error(`${scrubSecrets(e, secrets)}. It will be tried again on the next call.`); }
    // someone may have signed in again while this renewal ran: use that sign-in rather than pause it
    const now = await row(id);
    const fresh = now?.secret ? await openSecret<Secret>(now.secret) : null;
    if (fresh && !now?.paused_at && fresh.tokens.refreshToken !== s.tokens.refreshToken && !needsRefresh(fresh.tokens, Date.now())) return { token: fresh.tokens.accessToken, secrets: [fresh.tokens.accessToken, fresh.tokens.refreshToken, clientSecret], row: now! };
    await release();
    await pause(id, e, "refresh_failed", secrets);
    throw new Error(`${scrubSecrets(e, secrets)}. Tap Sign in again on Connections.`);
  }
  const { error } = await db().from("mcp_connections").update({ secret: await sealSecret({ ...s, tokens, renewing: undefined }), last_error: null, updated_at: new Date().toISOString() }).eq("id", id);
  if (error) throw new Error(error.message);
  await logEvent(id, "refreshed");
  return { token: tokens.accessToken, secrets: [tokens.accessToken, tokens.refreshToken, ...secrets], row: (await row(id))! };
}

// ---- The MCP client: initialize, then one tools/call. A short session per call keeps it simple
// on serverless, where nothing stays warm between runs.

class Refused extends Error {}

async function rpc(url: string, token: string, session: string | null, id: number | null, method: string, params: unknown, timeout = TIMEOUT_MS) {
  const res = await fetch(url, {
    method: "POST", cache: "no-store", redirect: "error", signal: AbortSignal.timeout(timeout),
    headers: {
      Authorization: `Bearer ${token}`, "Content-Type": "application/json", Accept: "application/json, text/event-stream",
      "MCP-Protocol-Version": MCP_PROTOCOL, ...(session ? { "Mcp-Session-Id": session } : {}),
    },
    body: JSON.stringify(id == null ? { jsonrpc: "2.0", method, params } : { jsonrpc: "2.0", id, method, params }),
  });
  const text = await res.text();
  if (res.status === 401 || res.status === 403) throw new Refused(`the server refused the sign-in (${res.status})`);
  if (!res.ok && id != null) throw new Error(`the server answered ${res.status}: ${scrubSecrets(text, [token]).slice(0, 160)}`);
  return { session: res.headers.get("mcp-session-id") ?? session, reply: id == null ? null : parseRpc(res.headers.get("content-type"), text, id) };
}

/** One short session: initialize, then the requests `work` makes. Errors are scrubbed; a refused sign-in pauses the server. */
type Call = (method: string, params: unknown) => Promise<unknown>;

/** initialize, then the requests `work` makes, on one short session with a token code already holds. */
async function session<T>(p: Prof, token: string, work: (call: Call) => Promise<T>): Promise<T> {
  const custom = p.kind === "custom";
  const timeout = custom ? CUSTOM_TIMEOUT_MS : TIMEOUT_MS;
  if (custom) await assertPublic(p.url);
  const init = await rpc(p.url, token, null, 1, "initialize", { protocolVersion: MCP_PROTOCOL, capabilities: {}, clientInfo: { name: CLIENT_NAME, version: "1" } }, timeout);
  if (init.reply && "error" in init.reply) throw new Error(`${p.name}: ${init.reply.error}`);
  await rpc(p.url, token, init.session, null, "notifications/initialized", {}, timeout).catch(() => undefined);
  let n = 1;
  return work(async (method, params) => {
    const res = await rpc(p.url, token, init.session, ++n, method, params, timeout);
    if (!res.reply || "error" in res.reply) throw new Error(`${p.name} ${method}: ${res.reply && "error" in res.reply ? res.reply.error : "no answer"}`);
    return res.reply.result;
  });
}

async function withSession<T>(p: Prof, work: (call: Call, row: Row) => Promise<T>, o: { evenIfPaused?: boolean } = {}): Promise<T> {
  const { token, secrets, row: r } = await accessToken(p, o);
  try {
    return await session(p, token, (call) => work(call, r));
  } catch (e) {
    const msg = scrubSecrets(e instanceof Error ? e.message : String(e), secrets);
    if (e instanceof Refused) { await pause(p.id, msg, "refused", secrets); throw new Error(`${p.name}: ${msg}. ${usesKey(p) ? "Paste a new key" : "Tap Sign in again"} on Connections.`); }
    throw new Error(msg);
  }
}

/** Every tool a server lists, as it sent them (names, descriptions, inputs, annotations), at most 10 pages. */
async function listRaw(call: Call): Promise<unknown[]> {
  const all: unknown[] = [];
  let cursor: string | null = null;
  for (let i = 0; i < 10; i++) {
    const r = (await call("tools/list", cursor ? { cursor } : {})) as { tools?: unknown; nextCursor?: unknown } | null;
    if (Array.isArray(r?.tools)) all.push(...r.tools);
    cursor = typeof r?.nextCursor === "string" && r.nextCursor ? r.nextCursor : null;
    if (!cursor) break;
  }
  return all;
}

/**
 * The tool check (slice 3): the profile's tools must still be on the server, taking the inputs code sends them.
 * `accept` (signing in) takes the tools as they are now. A read tool that no longer fits is off on its own and the rest
 * keep working (decided 2027-01-01); a write sign-in, which holds one tool, pauses whole. Returns the tools as saved.
 */
async function toolCheck(id: McpId, accept: boolean): Promise<Record<string, string>> {
  return withSession(builtIn(id), async (call, r) => {
    const raw = await listRaw(call);
    const c = checkTools(checkedTools(id), listedTools({ tools: raw }).tools, accept ? null : r.tools_seen, (t) => sentInputs(id, t));
    const note = toolCheckNote(c);
    const now = new Date().toISOString();
    if (note && MCP_SERVERS[id].writeTools.length) {
      await db().from("mcp_connections").update({ paused_at: now, last_error: `${note}. Sign in again once you've checked it`, updated_at: now }).eq("id", id);
      await logEvent(id, "tools_changed", note);
      throw new Error(`${MCP_SERVERS[id].name} is paused: ${note}. Sign in again on Connections once you've checked it.`);
    }
    const { error } = await db().from("mcp_connections").update({ tools_seen: c.seen, tools_checked_at: now, updated_at: now }).eq("id", id);
    if (error) throw new Error(missing(error.message) ? MCP_MISSING : error.message);
    // logged once, when a tool goes off or comes back, not at every check
    const before = accept ? {} : offTools(r.tools_seen);
    for (const [t, why] of Object.entries(c.off)) if (before[t] !== why) await logEvent(id, "tool_off", offWords(t, why));
    for (const t of Object.keys(before)) if (!c.off[t]) await logEvent(id, "tool_on", `${t}: the server takes what OPERATOR sends again`);
    if (accept || !r.tools_checked_at) await logEvent(id, "tools_checked", note || `${Object.keys(c.seen).length} tools as expected`);
    else if (toolUpdateNote(c)) await logEvent(id, "tools_accepted", toolUpdateNote(c));
    if (isExtraServer(id)) await keepServerList(id, keepListed(raw));
    return c.seen;
  });
}

// ---- A hosted server's other tools (connections at a glance slice 4b): listed at each tool check, the owner turns
// a read-only one on. Best effort before the migration: no columns, nothing listed, nothing on.

/** Saves the server's whole list and turns off any turned-on tool that is gone, changed or no longer only reads. */
async function keepServerList(id: McpId, listed: CustomTool[]) {
  const { data, error } = await db().from("mcp_connections").select("tools_on").eq("id", id).maybeSingle();
  if (error) return; // before the migration
  const kept = keepOn(((data as { tools_on?: Record<string, ToolOn> } | null)?.tools_on) ?? {}, listed);
  await db().from("mcp_connections").update({ tools_listed: listed, tools_on: kept.on }).eq("id", id);
  if (kept.turnedOff.length) await logEvent(id, "tool_off", `${kept.turnedOff.join(", ")}: the server changed ${kept.turnedOff.length === 1 ? "it" : "them"}`);
}

export interface HostedExtras { listed: CustomTool[]; on: Record<string, ToolOn> }

/** What a hosted server listed at its last check, and the extra tools turned on. Null before the migration or for another server. */
export async function hostedExtras(id: McpId): Promise<HostedExtras | null> {
  if (!isExtraServer(id)) return null;
  const { data, error } = await db().from("mcp_connections").select("tools_listed, tools_on").eq("id", id).maybeSingle();
  if (error) return null;
  const d = data as { tools_listed?: CustomTool[] | null; tools_on?: Record<string, ToolOn> | null } | null;
  return { listed: Array.isArray(d?.tools_listed) ? d!.tools_listed! : [], on: d?.tools_on ?? {} };
}

/** Turns one extra tool on (as the server lists it now) or off. The owner's action checks the member first. */
export async function setHostedTool(id: McpId, name: string, on: boolean): Promise<string> {
  const x = await hostedExtras(id);
  if (!x) throw new Error(MCP_MISSING);
  const r = await row(id);
  if (!r?.secret) throw new Error(`${MCP_SERVERS[id].name} isn’t connected.`);
  const next = { ...x.on };
  if (on) {
    const t = x.listed.find((l) => l.name === name);
    const no = cantTurnOnHosted(id, t);
    if (no) throw new Error(no);
    next[name] = turnOn(t!);
  } else delete next[name];
  const { error } = await db().from("mcp_connections").update({ tools_on: next, updated_at: new Date().toISOString() }).eq("id", id);
  if (error) throw new Error(missing(error.message) ? MCP_MISSING : error.message);
  await logEvent(id, on ? "tool_on" : "tool_off", name);
  return on ? next[name].label : x.on[name]?.label ?? name;
}

/**
 * Calls a turned-on extra tool on a hosted server, for an agent. Only core/tools/custom.ts calls it (lint). The tool
 * check runs first when due; the tool must still be on, unchanged and read-only; the inputs are checked like a custom
 * tool's, and the reply comes back as untrusted text.
 */
export async function callHostedTool(id: McpId, tool: string, checked: Record<string, string | number>): Promise<string> {
  if (!isExtraServer(id)) throw new Error("That server can’t have extra tools.");
  const r = await row(id);
  if (!r?.secret || r.paused_at) throw new Error(`${MCP_SERVERS[id].name} isn’t connected or is paused.`);
  if (stale(r.tools_checked_at)) await toolCheck(id, false);
  const x = await hostedExtras(id);
  const on = x?.on[tool], t = x?.listed.find((l) => l.name === tool);
  if (!on || !t) throw new Error(`${tool} isn’t turned on for ${MCP_SERVERS[id].name}.`);
  if (cantTurnOn(t) || t.fingerprint !== on.fingerprint) throw new Error(`${MCP_SERVERS[id].name} changed ${tool}, so it was turned off.`);
  const a = customArgs(t.inputs, on.pins, checked);
  if ("problem" in a) throw new Error(`Input refused: ${a.problem}`);
  return traced("tool_call", { "operator.server": id, "operator.tool": tool, "operator.tool_kind": "hosted_extra" }, () => withSession(builtIn(id), async (call) => {
    const out = toolPayload(await call("tools/call", { name: tool, arguments: a.args }));
    if ("error" in out) throw new Error(`${MCP_SERVERS[id].name} ${tool}: ${out.error.slice(0, 200)}`);
    return customReply(out.data);
  }));
}

const stale = (at: string | null) => !at || Date.now() - Date.parse(at) > TOOL_CHECK_HOURS * 3_600_000;

/**
 * Calls one of the read tools core/mcp-rules.ts names for this server, and returns its data.
 * Anything else is refused before a request is made. The tool check runs first when it's due.
 */
export async function callMcpTool(id: McpId, tool: string, args: Record<string, unknown>): Promise<unknown> {
  if (!mayCall(id, tool)) throw new Error(`${tool} isn't on the list of ${MCP_SERVERS[id].name} tools code may call.`);
  return traced("tool_call", { "operator.server": id, "operator.tool": tool, "operator.tool_kind": "read" }, () => {
    if (isGitHubApp(id)) return callGitHubTool(tool, args);
    if (isAppSignIn(id)) return callOwnSignInTool(id, tool, args, false);
    if (!isHosted(id)) return callLocalTool(id, tool, args);
    return callRemote(id, tool, args);
  });
}

/**
 * Calls one of a server's write tools. Only core/gateway imports this (lint enforces it), and only
 * after an approver approved the action and the gateway re-checked it against live data.
 */
export async function callWriteTool(id: McpId, tool: string, args: Record<string, unknown>): Promise<unknown> {
  if (!mayWrite(id, tool)) throw new Error(`${tool} isn't a write tool the gateway may call on ${MCP_SERVERS[id].name}.`);
  // Key use: an approved card's write, unless it runs inside a run, which names itself
  const by = openerNow().kind === "run" ? openerNow() : { kind: "approval" as const };
  return withUseBy(by, () => traced("tool_call", { "operator.server": id, "operator.tool": tool, "operator.tool_kind": "write" }, () => {
    if (isAppSignIn(id)) return callOwnSignInTool(id, tool, args, true);
    if (isHosted(id)) return callRemote(id, tool, args);
    return localCall(id, tool, args, true);
  }));
}

/** Who a Google sign-in belongs to, checked right after Connect, with the settings kept on its row; or why it can't be kept. */
type OwnWho = { label: string; settings: Record<string, string> } | { problem: string };
const gmailWho = async (token: string): Promise<OwnWho> => { const box = await gmailMailbox(token); return box ? { label: `as ${box}`, settings: { mailbox: box } } : { problem: "Gmail didn't say which mailbox this is" }; };
const calendarSignIn = async (token: string): Promise<OwnWho> => {
  const c = await calendarWho(token);
  return c.calendar ? { label: `as ${c.calendar}`, settings: { calendar: c.calendar, ...(c.timeZone ? { timeZone: c.timeZone } : {}) } } : { problem: "Google Calendar didn't say whose calendar this is" };
};
/** Whose Meta sign-in this is: Meta's list of what it granted must fit the profile, and it must see an ad account. */
const metaWho = async (id: McpId, token: string, before?: unknown): Promise<OwnWho> => {
  const c = await checkMetaSignIn(id, token, before);
  // the read sign-in keeps the owner's picks it still sees (or its one account); both sign-ins serve only those
  return { label: `${c.name}, ${c.workspace}${id === "meta" ? `, ${c.picked.length} turned on` : ""}`, settings: id === "meta" && c.picked.length ? { [PICKED_SETTING]: writePicked(c.picked) } : {} };
};
/** The ad accounts the owner turned on, kept on the read sign-in's row: one list for both Meta sign-ins. */
async function metaPicked(id: McpId, own: Row): Promise<string[]> {
  const r = id === "meta" ? own : await row("meta").catch(() => null);
  return r?.secret ? readPicked(r.settings?.[PICKED_SETTING]) : [];
}
const qboBase = () => (env.quickbooksSandbox ? QBO_SANDBOX_BASE : QBO_BASE);
/**
 * Our own servers signed in on the service's own page: Gmail (slice 6), Google Analytics (card 152b), Google Calendar (card 251),
 * Meta Ads (card 255), QuickBooks Online (card 241) and Square (card 242). `write` is true only from callWriteTool, so a server serving reads
 * and a write offers the write to the gateway alone. `q.realmId` is the company Intuit names on the redirect.
 */
const OWN_SIGN_IN: Partial<Record<McpId, { server: (profile: McpId, token: string, settings: Record<string, string>, write: boolean) => Handler; who: (token: string, q?: { realmId: string | null }) => Promise<OwnWho> }>> = {
  gmail_read: { server: (p, t) => gmailServer(p, t), who: gmailWho },
  gmail: { server: (p, t) => gmailServer(p, t), who: gmailWho },
  ga4: {
    server: (p, t, s) => ga4Server(p, t, s.propertyId ?? null),
    // a sign-in that sees no property is no use; one property is picked at once, more are picked on Connections
    who: async (token) => {
      const props = await ga4Properties(token);
      if (!props.length) return { problem: "this Google account can't see any Google Analytics property" };
      const one: Record<string, string> = props.length === 1 ? { propertyId: props[0].id, propertyName: props[0].name } : {};
      return { label: `${props.length} propert${props.length === 1 ? "y" : "ies"}`, settings: { properties: String(props.length), ...one } };
    },
  },
  calendar: { server: (p, t) => calendarServer(p, t), who: calendarSignIn },
  calendar_holds: { server: (p, t) => calendarServer(p, t), who: calendarSignIn },
  meta: { server: (p, t, s) => metaServer(p, t, readPicked(s[PICKED_SETTING])), who: (t) => metaWho("meta", t) },
  meta_pauses: { server: (p, t, s) => metaServer(p, t, readPicked(s[PICKED_SETTING])), who: (t) => metaWho("meta_pauses", t) },
  quickbooks: {
    server: (_p, t, s, write) => quickbooksServer({ base: qboBase(), realm: s.realmId ?? null, token: t, write }),
    // the company comes back on the redirect; its name is read with the new token, so a realm the token can't reach isn't kept
    who: async (token, q) => {
      const realm = q?.realmId ?? null;
      if (!realmOk(realm)) return { problem: "Intuit didn't say which QuickBooks company this is" };
      const name = await quickbooksCompany(qboBase(), realm, token);
      return name ? { label: `for ${name}`, settings: { realmId: realm, company: name } } : { problem: "QuickBooks didn't say which company this is" };
    },
  },
  // the professional account that signed in; its permissions were held to the profile from the token reply
  instagram: {
    server: (p, t) => instagramServer(p, t),
    who: async (token) => { const a = await instagramWho(token); return { label: `as @${a.username}`, settings: { account: a.username, accountId: a.id } }; },
  },
  tiktok: {
    server: (p, t) => tiktokServer(p, t),
    who: async (token) => { const a = await tiktokWho(token); return { label: `as ${a.name || "your TikTok account"}`, settings: { account: a.name } }; },
  },
  // who signed in, and the sign-in's scopes held to the profile exactly (Square's token reply doesn't list them)
  square: {
    server: (_p, t, _s, write) => squareServer({ host: squareHost(), token: t, write }),
    who: async (token) => { const w = await squareWho(squareHost(), token); const problem = squareScopeProblem(w.scopes); return problem ? { problem } : { label: `for ${w.name}`, settings: { merchantId: w.merchantId, business: w.name } }; },
  },
};

/**
 * One tools/call to our own Gmail, Google Analytics or Google Calendar server (slice 6, cards 152b, 251), with an access token the vault opens and renews
 * for this profile's sign-in. The server serves only this profile's tools. Errors are scrubbed; a
 * token Google no longer accepts pauses the sign-in.
 */
async function callOwnSignInTool(id: McpId, tool: string, args: Record<string, unknown>, write: boolean): Promise<unknown> {
  const name = MCP_SERVERS[id].name;
  const { token, secrets, row } = await accessToken(builtIn(id));
  const n = ++localSeq;
  const request = JSON.stringify({ jsonrpc: "2.0", id: n, method: "tools/call", params: { name: tool, arguments: args } });
  const g = OWN_SIGN_IN[id];
  if (!g) throw new Error(`${name} has no server here.`);
  // Meta: both sign-ins get the read sign-in's picked ad accounts
  const settings = isMeta(id) ? { ...(row.settings ?? {}), [PICKED_SETTING]: (await metaPicked(id, row)).join(",") } : row.settings ?? {};
  const body = JSON.stringify(await g.server(id, token, settings, write)(JSON.parse(request)));
  const rep = parseRpc("application/json", body, n);
  const out = "error" in rep ? { error: rep.error } : toolPayload(rep.result);
  if ("error" in out) {
    const msg = scrubSecrets(out.error, secrets);
    if (/^(Gmail|Analytics|Calendar|Meta|QuickBooks|Square|Instagram|TikTok) 401\b/.test(msg)) { const auth = MCP_SERVERS[id].auth; const by = isMeta(id) ? "Meta" : auth === "intuit" ? "Intuit" : auth === "square" ? "Square" : auth === "instagram" ? "Instagram" : auth === "tiktok" ? "TikTok" : "Google"; await pause(id, `${by} refused the sign-in (401)`, "refused", secrets); throw new Error(`${name}: ${by} refused the sign-in. Tap Sign in again on Connections.`); }
    throw new Error(`${name} ${tool}: ${msg}`);
  }
  return out.data;
}

async function callRemote(id: McpId, tool: string, args: Record<string, unknown>): Promise<unknown> {
  const name = MCP_SERVERS[id].name;
  const r = await row(id);
  const sent = sentInputs(id, tool), extra = sent ? Object.keys(args).filter((k) => !sent.includes(k)) : [];
  if (extra.length) throw new Error(`${name} ${tool}: ${extra.join(", ")} isn't on the list of inputs code sends (SENT_INPUTS in core/mcp-rules.ts).`);
  const seen = r?.secret && !r.paused_at && stale(r.tools_checked_at) ? await toolCheck(id, false) : r?.tools_seen;
  const off = offTools(seen)[tool];
  if (off && !r?.paused_at) throw new Error(`${name}'s ${offWords(tool, off)}. Sign in again on Connections once you've checked it.`);
  return withSession(builtIn(id), async (call) => {
    const out = toolPayload(await call("tools/call", { name: tool, arguments: args }));
    if ("error" in out) throw new Error(`${name} ${tool}: ${out.error}`);
    return out.data;
  });
}

// ---- Servers we run ourselves (slice 4), signed in with a key pasted on Connections.

type Handler = (raw: unknown) => Promise<unknown>;
const LOCAL: Partial<Record<McpId, { server: (key: string) => Handler; looksRight: (key: string) => boolean; who: (key: string) => Promise<{ name: string; workspace: string }> }>> = {
  notion: { server: notionServer, looksRight: looksLikeNotionKey, who: checkNotionKey },
  // an app sign-in's key ("app:…") is made here for one call (shopifyKeyFor), never pasted
  shopify: { server: shopifyServer, looksRight: (k) => { const kind = shopifyKeyKind(k); return kind === "token" || kind === "secret"; }, who: checkShopifyKey },
  mercury_files: { server: mercuryFilesServer, looksRight: looksLikeMercuryToken, who: checkMercuryFilesKey },
  klaviyo_drafts: { server: klaviyoDraftsServer, looksRight: looksLikeKlaviyoKey, who: checkKlaviyoDraftsKey },
  mailchimp: { server: (k) => mailchimpServer("mailchimp", k), looksRight: looksLikeMailchimpKey, who: checkMailchimpKey },
  mailchimp_drafts: { server: (k) => mailchimpServer("mailchimp_drafts", k), looksRight: looksLikeMailchimpKey, who: checkMailchimpKey },
  // the store address is the owner's: a public https host, checked right before every request
  woo: { server: (k) => wooServer("woo", k, assertPublic), looksRight: looksLikeWooKey, who: (k) => checkWooKey("woo", k, assertPublic) },
  woo_notes: { server: (k) => wooServer("woo_notes", k, assertPublic), looksRight: looksLikeWooKey, who: (k) => checkWooKey("woo_notes", k, assertPublic) },
  hubspot: { server: (k) => hubspotServer("hubspot", k), looksRight: looksLikeHubSpotKey, who: (k) => checkHubSpotKey("hubspot", k) },
  hubspot_deals: { server: (k) => hubspotServer("hubspot_deals", k), looksRight: looksLikeHubSpotKey, who: (k) => checkHubSpotKey("hubspot_deals", k) },
  // a key limited in Apollo to two free searches; a master key is refused by checkApolloKey
  apollo: { server: apolloServer, looksRight: looksLikeApolloKey, who: checkApolloKey },
  // a secret key (sk_) passes looksRight so the check can say why it is refused
  stripe: { server: (k) => stripeServer("stripe", k), looksRight: (k) => looksLikeStripeKey(k) || /^sk_(live|test)_/.test(k), who: checkStripeReadKey },
  stripe_drafts: { server: (k) => stripeServer("stripe_drafts", k), looksRight: (k) => looksLikeStripeKey(k) || /^sk_(live|test)_/.test(k), who: checkStripeDraftsKey },
  // the hosted browser agents look at pages with (docs/browser.md); it only reads
  browser: { server: browserServer, looksRight: (k) => /^bb_(live|test)_[A-Za-z0-9_-]{8,}$/.test(k), who: checkBrowserbaseKey },
};

/** Whether a server we run is connected and not paused. False when the tables are missing. */
export async function localReady(id: McpId): Promise<boolean> {
  const s = await mcpStatus(id);
  return !!s?.connected && !s.paused;
}

/**
 * Keeps a pasted key in the vault, after checking its shape and asking the service who it belongs
 * to. The key is never echoed back, logged or shown; a wrong key isn't kept.
 */
export async function saveMcpKey(id: McpId, pasted: string): Promise<{ name: string; workspace: string }> {
  const l = LOCAL[id];
  if (!l || usesConnect(id)) throw new Error(`${MCP_SERVERS[id].name} signs in on its own page, not with a key.`);
  if (!keys().current) throw new Error(VAULT_MISSING);
  const key = pasted.trim();
  if (!l.looksRight(key)) throw new Error(`That doesn't look like a ${MCP_SERVERS[id].name} integration key.`);
  let who: { name: string; workspace: string };
  try { who = await l.who(key); } catch (e) { throw new Error(`${MCP_SERVERS[id].name} didn't accept that key: ${scrubSecrets(e instanceof Error ? e.message : String(e), [key]).slice(0, 160)}`); }
  const now = new Date().toISOString();
  const { error } = await db().from("mcp_connections").upsert({ id, secret: await sealSecret({ key } satisfies KeySecret), connected_at: now, last_error: null, paused_at: null, updated_at: now }, { onConflict: "id" });
  if (error) throw new Error(missing(error.message) ? MCP_MISSING : error.message);
  await logEvent(id, "connected", `as ${who.name}${who.workspace ? ` in ${who.workspace}` : ""}`, [key]);
  return who;
}

// ---- Sign in with Shopify (one-click Shopify connect, slice 1, docs/shopify-connect.md): OPERATOR's own
// Shopify app. The app's secret stays in Vercel; each store's expiring tokens are sealed in the vault under
// the "shopify" connection, in place of a pasted key. Our Shopify server gets a key made for one call.

/** What the browser keeps (sealed, short-lived) between leaving for Shopify's permission page and coming back. No token. */
interface ShopifyPending { kind: "shopify_app"; state: string; shop: string; redirectUri: string; at: number; scopes?: string[]; back?: string | null; claim?: boolean }
/** Slice 4: a store installed from Shopify while nobody was signed in. Only its name; no token is kept until an owner connects it. */
interface ShopifyClaim { kind: "shopify_claim"; shop: string; at: number }
export const SHOPIFY_CLAIM_COOKIE = "cr_shopify_claim";
export const SHOPIFY_PENDING_COOKIE = "cr_shopify_pending";

/** Whether OPERATOR's Shopify app is set up here, and whether everyone sees its Connect button yet. */
export const shopifyAppReady = () => !!env.shopifyAppClientId && !!env.shopifyAppSecret;
export const shopifyAppShown = () => shopifyAppReady() && env.shopifyAppPublic;

/** A request Shopify signed (the install link opens our app URL with it): the store it names, or why not. */
export function shopifySignedShop(q: URLSearchParams): { shop: string } | { problem: string } {
  if (!env.shopifyAppSecret) return { problem: "OPERATOR's Shopify app isn't set up here (SHOPIFY_APP_SECRET)" };
  return checkShopifySigned(q, env.shopifyAppSecret, Math.floor(Date.now() / 1000));
}

/**
 * Where to send the owner: Shopify's permission page for one store, asking for the read scopes only, or (slice 3)
 * the scopes `scopesToAsk` worked out for one store action, coming `back` to that page in OPERATOR afterwards.
 */
export function startShopifyApp(shop: string, redirectUri: string, o: { scopes?: readonly string[]; back?: string | null; claim?: boolean } = {}): { url: string; pending: string } {
  if (!shopifyAppReady()) throw new Error("set SHOPIFY_APP_CLIENT_ID and SHOPIFY_APP_SECRET in Vercel (OPERATOR's Shopify app) first");
  if (!keys().current) throw new Error(VAULT_MISSING);
  if (!validShop(shop)) throw new Error("that isn't a .myshopify.com store");
  const scopes = [...(o.scopes ?? APP_READ_SCOPES)];
  const state = b64url(randomBytes(18));
  const url = shopifyAuthorizeUrl(shop, { clientId: env.shopifyAppClientId!, scopes, redirectUri, state });
  return { url, pending: seal({ kind: "shopify_app", state, shop, redirectUri, at: Date.now(), scopes, back: safeBack(o.back), ...(o.claim ? { claim: true, scopes: [...APP_READ_SCOPES] } : {}) } satisfies ShopifyPending) };
}

/** The store connected through OPERATOR's app and the profile's write scopes Shopify granted it; null for a pasted key, a paused or no connection. */
export async function shopifyAppGrant(): Promise<{ shop: string; writes: string[] } | null> {
  const r = await row("shopify");
  const st = (r?.settings ?? {}) as { via?: unknown; shop?: unknown; writes?: unknown };
  if (!r?.secret || r.paused_at || st.via !== "app" || !validShop(st.shop)) return null;
  return { shop: st.shop, writes: typeof st.writes === "string" ? grantedWrites(st.writes.split(",")) : [] };
}

/**
 * Slice 3: why a change that turns on store actions is refused, while the store connected through the app hasn't
 * granted their write scopes; null when nothing is held back (or the store isn't connected through the app).
 */
export async function shopifyScopeProblem(before: readonly string[], next: readonly string[], label: (tool: string) => string): Promise<string | null> {
  return scopeGapWords(scopeGaps(before, next, (await shopifyAppGrant())?.writes ?? null), label);
}

/** Slice 3: Shopify's permission page for the write scopes one store action needs, on the store connected through the app. */
export async function startShopifyScopes(tool: string, redirectUri: string, back: string | null): Promise<{ url: string; pending: string } | { granted: true }> {
  const g = await shopifyAppGrant();
  if (!g) throw new Error("Shopify isn't connected through OPERATOR's Shopify app here. Connect it on Connections first");
  const scopes = scopesToAsk(g.writes, tool);
  if (!missingWrites(tool, g.writes).length) return { granted: true };
  return startShopifyApp(g.shop, redirectUri, { scopes, back });
}

/**
 * Back from Shopify's permission page: Shopify's signature, our state and the store all checked, the code
 * traded for an expiring token pair, the grant held to the profile, then kept in the vault. A grant that
 * fails a check is not kept.
 */
export async function finishShopifyApp(sealedPending: string | undefined, q: URLSearchParams): Promise<{ shop: string; name: string; back: string | null }> {
  const p = sealedPending ? open<ShopifyPending>(sealedPending) : null;
  if (!p || p.kind !== "shopify_app" || Date.now() - p.at > PENDING_MINUTES * 60_000) throw new Error("the sign-in took too long or was started elsewhere. Start again from Connections.");
  if (p.claim) throw new Error("this sign-in was started before anyone was signed in. Open OPERATOR from Shopify admin, Apps, to finish.");
  const signed = shopifySignedShop(q);
  if ("problem" in signed) throw new Error(signed.problem);
  if (signed.shop !== p.shop || q.get("state") !== p.state) throw new Error("the sign-in didn't match the one started here. Start again from Connections.");
  const code = q.get("code") ?? "";
  const tokens = await appTradeCode(p.shop, code);
  const secrets = [code, tokens.accessToken, tokens.refreshToken, env.shopifyAppSecret];
  const problem = grantProblem(tokens.scopes, p.scopes ?? APP_READ_SCOPES);
  let who: { name: string; scopes: string[] } | null = null, why = problem;
  if (!why) { try { who = await checkShopifyApp(appKey(p.shop, tokens.accessToken), p.shop); } catch (e) { why = scrubSecrets(e instanceof Error ? e.message : String(e), secrets); } }
  if (why || !who) {
    await logEvent("shopify", "refused", why ?? "Shopify didn't say which store this is", secrets);
    throw new Error(`${why ?? "Shopify didn't say which store this is"}, so it wasn't kept. Start again from Connections.`);
  }
  await store("shopify", { app: { shop: p.shop, tokens: { ...tokens, scopes: who.scopes } } });
  // the granted write scopes ride on the row (not secret), so a sheet can tell which store actions Shopify allows
  const writes = grantedWrites(who.scopes);
  await db().from("mcp_connections").update({ settings: { via: "app", shop: p.shop, store: who.name, writes: writes.join(",") } }).eq("id", "shopify");
  await logEvent("shopify", "connected", `as ${who.name} (${p.shop}) with OPERATOR's Shopify app${writes.length ? `, allowed ${writes.join(", ")}` : ""}`, secrets);
  return { shop: p.shop, name: who.name, back: safeBack(p.back) };
}

// one refresh at a time per store on this instance; a refresh rotates both tokens
/** Whether a callback finishes a claim (an install started on Shopify with nobody signed in): read before choosing the path. */
export const shopifyPendingIsClaim = (sealedPending: string | undefined) => !!(sealedPending && open<ShopifyPending>(sealedPending)?.claim);

/**
 * Slice 4: back from Shopify for an install with nobody signed in. Shopify's signature, our state and the store are
 * checked; the code is NOT traded, so no token exists outside a business. Returns the sealed claim for the cookie.
 */
export function finishShopifyClaim(sealedPending: string | undefined, q: URLSearchParams): { shop: string; claim: string } {
  const p = sealedPending ? open<ShopifyPending>(sealedPending) : null;
  if (!p || p.kind !== "shopify_app" || !p.claim || Date.now() - p.at > PENDING_MINUTES * 60_000) throw new Error("the install took too long or was started elsewhere. Open OPERATOR from Shopify admin, Apps.");
  const signed = shopifySignedShop(q);
  if ("problem" in signed) throw new Error(signed.problem);
  if (signed.shop !== p.shop || q.get("state") !== p.state) throw new Error("the install didn't match the one started here. Open OPERATOR from Shopify admin, Apps.");
  return { shop: p.shop, claim: seal({ kind: "shopify_claim", shop: p.shop, at: Date.now() } satisfies ShopifyClaim) };
}

/** The store a claim cookie names, while it is fresh; null otherwise. */
export function readShopifyClaim(sealed: string | undefined): string | null {
  const c = sealed ? open<ShopifyClaim>(sealed) : null;
  return c && c.kind === "shopify_claim" && validShop(c.shop) && Date.now() - c.at <= CLAIM_MINUTES * 60_000 ? c.shop : null;
}

/** The app's client id, for the page inside Shopify admin (App Bridge reads it; not a secret). */
export const shopifyAppClientId = () => env.shopifyAppClientId ?? "";

const shopifyRefreshing = new Map<string, Promise<AppTokens>>();

/** The key our Shopify server gets for one call, refreshing the access token first when its hour is nearly up. */
async function shopifyKeyFor(s: ShopifyAppSecret, force = false): Promise<string> {
  const { shop, tokens } = s.app;
  if (!force && !appNeedsRefresh(tokens, Date.now())) return appKey(shop, tokens.accessToken);
  const lock = `${await orgId()}:${shop}`;
  let pending = shopifyRefreshing.get(lock);
  if (!pending) {
    pending = (async () => {
      try {
        const next = await appRefresh(shop, tokens.refreshToken, tokens.scopes);
        await store("shopify", { app: { shop, tokens: next } });
        await logEvent("shopify", "refreshed", undefined, [tokens.refreshToken, next.accessToken, next.refreshToken]);
        return next;
      } catch (e) {
        const msg = scrubSecrets(e instanceof Error ? e.message : String(e), [tokens.accessToken, tokens.refreshToken, env.shopifyAppSecret]);
        if (/^Shopify 401\b/.test(msg)) { await pause("shopify", "Shopify refused to renew the sign-in (401)", "refused", [tokens.refreshToken]); throw new Error("Shopify refused to renew the sign-in. Sign in with Shopify again on Connections."); }
        throw new Error(msg);
      } finally { shopifyRefreshing.delete(lock); }
    })();
    shopifyRefreshing.set(lock, pending);
  }
  return appKey(shop, (await pending).accessToken);
}

// ---- The app's webhooks (slice 2, docs/shopify-connect.md): one address for every store, /api/shopify/webhooks.

/** Whether Shopify signed this webhook body with OPERATOR's Shopify app secret (from Vercel). */
export const shopifyWebhookSigned = (body: string, hmac: string | null) => webhookHmacOk(body, hmac, env.shopifyAppSecret);

/** The app's sign-in for one store in the current business, when it is an app sign-in for that store. */
async function shopifyAppRow(shop: string) {
  const r = await row("shopify");
  return r && r.settings?.via === "app" && r.settings?.shop === shop ? r : null;
}

/**
 * The store uninstalled OPERATOR's app: its tokens are forgotten and the connection pauses until the owner connects
 * again. The store's name stays on the row, so Shopify's shop/redact two days later still finds the business.
 */
export async function shopifyAppUninstalled(shop: string): Promise<boolean> {
  if (!(await shopifyAppRow(shop))) return false;
  const now = new Date().toISOString();
  const why = `OPERATOR's Shopify app was uninstalled from ${shop}. Connect Shopify again to use it.`;
  const { error } = await db().from("mcp_connections").update({ secret: null, paused_at: now, last_error: why, updated_at: now }).eq("id", "shopify");
  if (error) throw new Error(error.message);
  await logEvent("shopify", "disconnected", `uninstalled in Shopify (${shop})`);
  return true;
}

/** Shopify's shop/redact for a store that uninstalled: the connection row itself is deleted. Settings and events are the job's. */
export async function shopifyAppForget(shop: string): Promise<boolean> {
  if (!(await shopifyAppRow(shop))) return false;
  const { error } = await db().from("mcp_connections").delete().eq("id", "shopify");
  if (error) throw new Error(error.message);
  await logEvent("shopify", "disconnected", `Shopify asked OPERATOR to erase ${shop}'s data`);
  return true;
}

/**
 * The daily refresh for a store nobody has used (slice 2): its refresh token lasts 90 days and only a refresh
 * renews it, so one with under 30 days left is refreshed here. Returns what happened, for the scheduler's log.
 */
export async function refreshDormantShopify(now = Date.now()): Promise<"refreshed" | "not due" | "none"> {
  if (!shopifyAppReady()) return "none";
  const r = await row("shopify");
  if (!r?.secret || r.paused_at || r.settings?.via !== "app") return "none";
  const s = await readSecret<KeySecret | ShopifyAppSecret>("shopify", r);
  if (!s || !("app" in s) || !dormantRefreshDue(s.app.tokens, now)) return "not due";
  await shopifyKeyFor(s, true);
  return "refreshed";
}

let localSeq = 0;

/**
 * One tools/call to a server we run, with the key the vault opens for this call. Read tools for
 * agents, report tools for code delivering a report. Request and reply cross as JSON and are read
 * like any server's reply. Errors are scrubbed; a key the service no longer accepts pauses it.
 */
export const callLocalTool = (id: McpId, tool: string, args: Record<string, unknown>) => localCall(id, tool, args, false);

/** `write`: only callWriteTool passes true, for a profile's write tool (the gateway, after an approver approves). */
async function localCall(id: McpId, tool: string, args: Record<string, unknown>, write: boolean): Promise<unknown> {
  const name = MCP_SERVERS[id].name;
  const l = LOCAL[id];
  if (!l || usesConnect(id)) throw new Error(`${name} isn't a server we run with a pasted key.`);
  if (write ? !mayWrite(id, tool) : !mayCall(id, tool) && !mayReport(id, tool)) throw new Error(`${tool} isn't on the list of ${name} tools code may call.`);
  const r = await row(id);
  if (r?.paused_at) throw new Error(`${name} is paused: ${r.last_error ?? "its key stopped working"}. Paste a new key on Connections.`);
  const opened = r ? await readSecret<KeySecret | ShopifyAppSecret>(id, r) : null;
  // a Shopify app sign-in: a fresh access token for this one call, refreshed and kept rotated here
  const s: KeySecret | null = opened && "app" in opened && id === "shopify" ? { key: await shopifyKeyFor(opened) } : opened && "key" in opened ? opened : null;
  if (!s?.key) throw new Error(r?.secret ? `${name}'s key can't be unlocked with MCP_SECRET_KEY or MCP_SECRET_KEY_OLD. Paste it again on Connections.` : `${name} isn't connected. Paste its key on Connections.`);
  const n = ++localSeq;
  // the browser: a site's saved sign-in is opened here, for an agent the owner picked, never passed in by a caller
  const callArgs = id === "browser" ? await browserArgs(tool, args) : args;
  const request = JSON.stringify({ jsonrpc: "2.0", id: n, method: "tools/call", params: { name: tool, arguments: callArgs } });
  const body = JSON.stringify(await l.server(s.key)(JSON.parse(request)));
  const rep = parseRpc("application/json", body, n);
  const out = "error" in rep ? { error: rep.error } : toolPayload(rep.result);
  if ("error" in out) {
    const msg = scrubSecrets(out.error, [s.key]);
    // 401 is a key the service no longer accepts; Notion's 403 and 404 are a page not shared with the integration
    if (/^(Notion|Shopify|Mercury|Klaviyo|Stripe|Mailchimp|WooCommerce|HubSpot|Apollo|Browserbase) 401\b/.test(msg)) { await pause(id, `${name} refused the key (401)`, "refused", [s.key]); throw new Error(`${name} refused the key. Paste a new one on Connections.`); }
    throw new Error(`${name} ${tool}: ${msg}`);
  }
  return out.data;
}

// ---- Sites and sign-ins for the Browser (docs/browser.md, slice 2). Browserbase keeps a site's saved sign-in (a
// Context); the vault keeps only its id, sealed on the site's row and opened here. The owner signs in in a live view.

interface SiteSecretRow { host: string; status: string; context_sealed: string | null; pending_session: string | null; signed_in_at: string | null }
const SITE_COLS = "host, status, context_sealed, pending_session, signed_in_at";

async function siteRow(host: string): Promise<SiteSecretRow> {
  const { data, error } = await db().from("browser_sites").select(SITE_COLS).eq("host", host).maybeSingle();
  if (error) throw new Error(missing(error.message) ? "The browser_sites table isn't set up yet: apply 20270217090000_browser_sites.sql." : error.message);
  if (!data) throw new Error("That site isn't on the list.");
  return data as SiteSecretRow;
}
const contextOf = async (r: SiteSecretRow) => {
  const c = r.context_sealed ? (await openSecret<{ context: string }>(r.context_sealed))?.context ?? null : null;
  if (c) await noteUse(`site:${r.host}`);
  return c;
};

async function browserKey(): Promise<string> {
  const r = await row("browser");
  if (r?.paused_at) throw new Error(`Browser is paused: ${r.last_error ?? "its key stopped working"}. Paste a new key on Connections.`);
  const s = r ? await readSecret<KeySecret>("browser", r) : null;
  if (!s?.key) throw new Error("Browser isn't connected. Paste your Browserbase key on Connections › Web › Sign-ins.");
  return s.key;
}

/**
 * browser_open's arguments as the server gets them: a caller's own `context` is dropped, and a site's saved sign-in
 * is added only when the site's row is signed in now (checked again here, by the same rule).
 */
async function browserArgs(tool: string, args: Record<string, unknown>): Promise<Record<string, unknown>> {
  const rest = { ...args };
  delete rest.context;
  // an approved form (slice 3, only from core/gateway): its site stays the one place the browser may go; the sign-in
  // is opened only when the form was filled signed in and the site is still signed in
  if (tool === "browser_submit") {
    if (typeof rest.site !== "string") throw new Error("The form has no site.");
    if (rest.signed_in !== true) return rest;
    const r = await siteRow(rest.site);
    const view = readSiteRow(r);
    if (!view || signInFor(rest.site, [view]) !== rest.site) throw new Error(`The form was filled signed in to ${rest.site}, and that sign-in isn't saved any more. Nothing was sent.`);
    const context = await contextOf(r);
    if (!context) throw new Error(`The saved sign-in for ${rest.site} can't be opened. Sign in again on Connections › Web › Sites. Nothing was sent.`);
    return { ...rest, context };
  }
  if (tool !== "browser_open" || typeof rest.site !== "string") return { ...rest, site: null };
  const r = await siteRow(rest.site);
  const view = readSiteRow(r);
  if (!view || signInFor(rest.site, [view]) !== rest.site) throw new Error(`There's no working sign-in for ${rest.site}. Sign in again on Connections › Web › Sites.`);
  const context = await contextOf(r);
  if (!context) throw new Error(`The saved sign-in for ${rest.site} can't be opened. Sign in again on Connections › Web › Sites.`);
  return { ...rest, context };
}

/** Opens a live browser for the owner to sign in to a listed site. Returns the live view address, shown once. */
export async function startSiteSignIn(host: string): Promise<{ live: string; minutes: number; opened: boolean }> {
  const key = await browserKey();
  const r = await siteRow(host);
  if (r.pending_session) await endSession(key, r.pending_session);
  const had = await contextOf(r);
  const started = await startLiveSignIn(key, { context: had, url: `https://${host}/` });
  const now = new Date().toISOString();
  const patch: Record<string, unknown> = { pending_session: started.session, pending_at: now, updated_at: now };
  if (started.made) patch.context_sealed = await sealSecret({ context: started.context });
  const { error } = await db().from("browser_sites").update(patch).eq("host", host);
  if (error) { await endSession(key, started.session); if (started.made) await forgetContext(key, started.context).catch(() => {}); throw new Error(error.message); }
  return { live: started.live, minutes: SITE_CAPS.signInMinutes, opened: started.opened };
}

/** The owner tapped Save sign-in: the live browser ends, and Browserbase saves its session into the site's Context. */
export async function saveSiteSignIn(host: string): Promise<void> {
  const key = await browserKey();
  const r = await siteRow(host);
  if (!r.pending_session || !r.context_sealed) throw new Error("No sign-in browser is open for that site. Tap Sign in first.");
  await endSession(key, r.pending_session);
  const now = new Date().toISOString();
  const { error } = await db().from("browser_sites").update({ status: "signed_in", signed_in_at: now, pending_session: null, pending_at: null, updated_at: now }).eq("host", host);
  if (error) throw new Error(error.message);
}

/** The owner closed the sheet without saving: the live browser ends; a Context made for it is deleted. */
export async function cancelSiteSignIn(host: string): Promise<void> {
  const key = await browserKey();
  const r = await siteRow(host);
  if (r.pending_session) await endSession(key, r.pending_session);
  const patch: Record<string, unknown> = { pending_session: null, pending_at: null, updated_at: new Date().toISOString() };
  if (r.status === "none" && r.context_sealed) {
    const c = await contextOf(r);
    if (c) await forgetContext(key, c).catch(() => {});
    patch.context_sealed = null;
  }
  const { error } = await db().from("browser_sites").update(patch).eq("host", host);
  if (error) throw new Error(error.message);
}

/** Forget: the saved sign-in is deleted at Browserbase, and no agent opens the site signed in any more. */
export async function forgetSiteSignIn(host: string): Promise<void> {
  const r = await siteRow(host);
  const c = await contextOf(r);
  if (c || r.pending_session) {
    const key = await browserKey();
    if (r.pending_session) await endSession(key, r.pending_session);
    if (c) await forgetContext(key, c);
  }
  const { error } = await db().from("browser_sites").update({ status: "none", context_sealed: null, pending_session: null, pending_at: null, signed_in_at: null, updated_at: new Date().toISOString() }).eq("host", host);
  if (error) throw new Error(error.message);
}

// ---- GitHub (engineering isolation slice 1, docs/engineering.md): our own read-only server on the
// business's install of OPERATOR's GitHub App. The vault keeps only the installs; each call mints a token.

/** OPERATOR's GitHub App from Vercel, or why it isn't set up. */
function githubApp(): GitHubApp {
  if (!env.githubAppId || !env.githubAppPrivateKey) throw new Error("set GITHUB_APP_ID and GITHUB_APP_PRIVATE_KEY in Vercel (OPERATOR's GitHub App) first");
  return { id: env.githubAppId, key: env.githubAppPrivateKey };
}

/** GitHub's installs and the picked repos, opened, or why GitHub can't be read now. */
async function githubState(o: { evenIfPaused?: boolean } = {}): Promise<{ installations: Installation[]; repos: string[]; settings: Record<string, string> }> {
  const r = await row("github");
  if (r?.paused_at && !o.evenIfPaused) throw new Error(`GitHub is paused: ${r.last_error ?? "the app stopped answering"}. Tap Connect again on Connections.`);
  const s = r ? await readSecret<GitHubSecret>("github", r) : null;
  if (!s?.installations?.length) throw new Error(r?.secret ? "GitHub's install can't be unlocked with MCP_SECRET_KEY or MCP_SECRET_KEY_OLD. Tap Connect again on Connections." : "GitHub isn't connected. Tap Connect on Connections.");
  return { installations: s.installations, repos: readRepos(r?.settings?.repos), settings: r?.settings ?? {} };
}

/** One tools/call to our GitHub server, over the picked repos only. An install GitHub no longer takes pauses GitHub. */
async function callGitHubTool(tool: string, args: Record<string, unknown>): Promise<unknown> {
  const { installations, repos } = await githubState();
  const n = ++localSeq;
  const request = JSON.stringify({ jsonrpc: "2.0", id: n, method: "tools/call", params: { name: tool, arguments: args } });
  const body = JSON.stringify(await githubServer(githubApp(), installations, repos)(JSON.parse(request)));
  const rep = parseRpc("application/json", body, n);
  const out = "error" in rep ? { error: rep.error } : toolPayload(rep.result);
  if ("error" in out) {
    const msg = scrubSecrets(out.error);
    if (/^GitHub (401|refused)\b/.test(msg)) { await pause("github", msg.replace(/^GitHub (401|refused):?\s*/, "").slice(0, 200) || "GitHub refused the app", "refused", []); throw new Error(`GitHub: ${msg}. Tap Connect again on Connections.`); }
    throw new Error(`GitHub ${tool}: ${msg}`);
  }
  return out.data;
}

export interface GitHubView { accounts: string[]; reachable: { name: string; defaultBranch: string }[]; reading: Awaited<ReturnType<typeof githubRepoLines>>; problem: string | null }

/** For Connections: the repos the installs can see and, for each one turned on, its branch, open pull requests and checks. */
export async function githubView(): Promise<GitHubView> {
  const { installations, repos } = await githubState({ evenIfPaused: true });
  const accounts = installations.map((i) => i.account);
  try {
    const app = githubApp();
    const [reachable, reading] = await Promise.all([githubReachableRepos(app, installations), githubRepoLines(app, installations, repos)]);
    return { accounts, reachable, reading, problem: null };
  } catch (e) {
    return { accounts, reachable: [], reading: repos.map((repo) => ({ repo, branch: null, openPrs: null, checks: null, problem: null })), problem: scrubSecrets(e instanceof Error ? e.message : String(e)).slice(0, 200) };
  }
}

/**
 * Before a fire of an agent with code work: its repo's default branch and open pull requests, or why GitHub
 * can't be read (the run fires anyway), or off when the repo isn't turned on any more. Never throws.
 */
export async function githubRepoWork(repo: string): Promise<RepoWork> {
  try {
    const { installations, repos } = await githubState();
    if (!repos.some((r) => r.toLowerCase() === repo.toLowerCase())) return { off: true };
    return await githubOpenWork(githubApp(), installations, repos, repo);
  } catch (e) {
    return { problem: scrubSecrets(e instanceof Error ? e.message : String(e)).slice(0, 200) };
  }
}

/** One pull request in a repo turned on for GitHub (finish_run's pr, the run page), or why it can't be read. Never throws. */
export async function githubPrHead(repo: string, n: number): Promise<PrHead | { problem: string }> {
  try {
    const { installations, repos } = await githubState();
    if (!repos.some((r) => r.toLowerCase() === repo.toLowerCase())) return { problem: `${repo} isn't turned on for GitHub on Connections.` };
    return await githubPull(githubApp(), installations, repos, repo, n);
  } catch (e) {
    return { problem: scrubSecrets(e instanceof Error ? e.message : String(e)).slice(0, 200) };
  }
}

/** Turns one repo on or off for agents. Only a repo the installs can see right now can be turned on. */
export async function setGitHubRepo(repo: string, on: boolean): Promise<void> {
  const { installations, settings } = await githubState({ evenIfPaused: true });
  const reachable = on ? (await githubReachableRepos(githubApp(), installations)).map((r) => r.name) : [];
  const t = toggleRepo(settings.repos, repo, on, reachable);
  if ("problem" in t) throw new Error(t.problem);
  await saveMcpSetting("github", "repos", t.repos || null);
  await logEvent("github", on ? "tool_on" : "tool_off", `${on ? "reading" : "stopped reading"} ${repo}`);
}

/** Every ad account the Meta read sign-in sees, with which ones the owner turned on: for the picker on Connections only. */
export async function metaAccountChoices(): Promise<{ accounts: AccountRow[]; picked: string[] }> {
  const { token, secrets, row: r } = await accessToken(builtIn("meta"));
  try {
    return { accounts: await metaAccountsSeen(token), picked: readPicked(r.settings?.[PICKED_SETTING]) };
  } catch (e) { throw new Error(scrubSecrets(e instanceof Error ? e.message : String(e), secrets)); }
}

/** Turns one ad account on or off for agents (decided 2026-12-05). Only an account the read sign-in sees right now can be turned on. */
export async function setMetaAccount(account: string, on: boolean): Promise<{ name: string; picked: number }> {
  const { accounts, picked } = await metaAccountChoices();
  const t = togglePicked(picked.join(","), account, on, accounts);
  if ("problem" in t) throw new Error(t.problem);
  await saveMcpSetting("meta", PICKED_SETTING, t.picked.length ? writePicked(t.picked) : null);
  const name = accounts.find((a) => a.id === account)?.name || account;
  await logEvent("meta", on ? "tool_on" : "tool_off", `${on ? "turned on" : "turned off"} ad account ${account}`);
  return { name, picked: t.picked.length };
}

// ---- Custom servers (docs/custom-servers.md, slice 1): added by the owner by address. Their
// profile is a mcp_custom_servers row; their sign-in sits in mcp_connections under the same id,
// sealed in the vault. Every tool starts off; the limits are in core/custom-mcp-rules.ts.

type CustomRow = { id: string; name: string; url: string; auth: CustomAuth; scopes: string[] | null; scopes_offered: string[] | null; tools: CustomTool[] | null; tools_on: Record<string, ToolOn> | null; seen?: unknown };
export const CUSTOM_MISSING = "The custom servers table isn't set up yet: apply supabase/migrations/20261130090000_custom_mcp_servers.sql.";
const CUSTOM_COLS = "id, name, url, auth, scopes, scopes_offered, tools, tools_on";
// `seen` (goals from connector numbers slice 1, 20270201090000_connector_numbers.sql): read when the column is there
const SEEN_COLS = `${CUSTOM_COLS}, seen`;
const toCustom = (r: CustomRow): CustomServer => ({ id: r.id, name: r.name, url: r.url, auth: r.auth, scopes: r.scopes ?? [], scopesOffered: r.scopes_offered ?? [], tools: r.tools ?? [], toolsOn: r.tools_on ?? {}, seen: readSeen(r.seen) });
const noSeen = (e: { message: string } | null) => !!e && /seen/.test(e.message);

/** Every custom server, oldest first. Empty when the table is missing. */
export async function listCustomServers(): Promise<CustomServer[]> {
  const first = await db().from("mcp_custom_servers").select(SEEN_COLS).order("created_at");
  const { data, error } = noSeen(first.error) ? await db().from("mcp_custom_servers").select(CUSTOM_COLS).order("created_at") : first;
  if (error) return [];
  return (data as unknown as CustomRow[]).map(toCustom);
}

export async function getCustomServer(id: string): Promise<CustomServer | null> {
  if (!isCustomId(id)) return null;
  const first = await db().from("mcp_custom_servers").select(SEEN_COLS).eq("id", id).maybeSingle();
  const { data, error } = noSeen(first.error) ? await db().from("mcp_custom_servers").select(CUSTOM_COLS).eq("id", id).maybeSingle() : first;
  if (error) throw new Error(missing(error.message) ? CUSTOM_MISSING : error.message);
  return data ? toCustom(data as unknown as CustomRow) : null;
}

async function profOf(id: string): Promise<Prof> {
  if (isMcpId(id)) return builtIn(id);
  const c = await getCustomServer(id);
  if (!c) throw new Error("That server isn't on Connections any more.");
  return customProf(c);
}

async function updateCustom(id: string, patch: Record<string, unknown>) {
  const { error } = await db().from("mcp_custom_servers").update({ ...patch, updated_at: new Date().toISOString() }).eq("id", id);
  if (error) throw new Error(missing(error.message) ? CUSTOM_MISSING : error.message);
}

/**
 * Adds a server by its address, with every tool off and nothing signed in yet. The address must be
 * a public https host. For a server that signs in on its own page, its sign-in details are read
 * now (and checked) so the owner can tick scopes before connecting.
 */
export async function addCustomServer(input: { name: string; url: string; auth: string }): Promise<string> {
  const n = checkServerName(input.name);
  if ("problem" in n) throw new Error(n.problem);
  const a = checkAddress(input.url);
  if ("problem" in a) throw new Error(a.problem);
  if (input.auth !== "oauth" && input.auth !== "key") throw new Error("Pick how the server signs in.");
  if (!keys().current) throw new Error(VAULT_MISSING);
  for (const id of MCP_IDS) if (resourceOf(MCP_SERVERS[id].url) === resourceOf(a.url)) throw new Error(`That’s the ${MCP_SERVERS[id].name} server, which is already on Connections.`);
  const have = await listCustomServers();
  if (have.length >= MAX_CUSTOM_SERVERS) throw new Error(`There are already ${MAX_CUSTOM_SERVERS} custom servers. Remove one first.`);
  if (have.some((c) => resourceOf(c.url) === resourceOf(a.url))) throw new Error("That server is already on Connections.");
  await assertPublic(a.url);
  let offered: string[] = [];
  if (input.auth === "oauth") {
    let auth: AuthServer;
    try { auth = await discover(a.url, true); } catch (e) { throw new Error(`Couldn’t read how ${n.name} signs in (${e instanceof Error ? e.message : String(e)}). If it gave you a key, add it with a key instead.`); }
    if (!auth.registration_endpoint) throw new Error(`${n.name} doesn’t let apps register themselves, so it can’t sign in on its own page from here. If it gave you a key, add it with a key instead.`);
    offered = (auth.scopes_supported ?? []).filter((s) => s.length <= 120 && !/\s/.test(s)).slice(0, 60);
  }
  let id = "";
  for (let i = 0; i < 5 && !id; i++) { const c = `c_${randomBytes(6).toString("hex").slice(0, 8)}`; if (CUSTOM_ID.test(c) && !have.some((h) => h.id === c)) id = c; }
  const { error } = await db().from("mcp_custom_servers").insert({ id, name: n.name, url: a.url, auth: input.auth, scopes_offered: offered });
  if (error) throw new Error(missing(error.message) ? CUSTOM_MISSING : error.message);
  await logEvent(id, "added", `${n.name} at ${new URL(a.url).host}, ${input.auth === "oauth" ? "signs in on its own page" : "with a key"}`);
  return id;
}

/** The scopes to ask for when connecting: only ones the owner ticked and the server offers. Nothing is ticked to start. */
export async function saveCustomScopes(id: string, chosen: string[]): Promise<void> {
  const c = await getCustomServer(id);
  if (!c) throw new Error("That server isn't on Connections any more.");
  const s = checkScopes(chosen, c.scopesOffered);
  if ("problem" in s) throw new Error(s.problem);
  await updateCustom(id, { scopes: s.scopes });
}

/**
 * Locks a custom server's key in the vault, after the server accepts it (it must answer
 * initialize and tools/list with it). The key is never echoed back, logged or shown.
 */
export async function saveCustomKey(id: string, pasted: string): Promise<{ tools: number }> {
  const c = await getCustomServer(id);
  if (!c) throw new Error("That server isn't on Connections any more.");
  if (c.auth !== "key") throw new Error(`${c.name} signs in on its own page, not with a key.`);
  if (!keys().current) throw new Error(VAULT_MISSING);
  const key = pasted.trim().replace(/^Bearer\s+/i, "");
  if (!looksLikeKey(key)) throw new Error("That doesn’t look like a key: one line, no spaces.");
  let raw: unknown[];
  try { raw = await session(customProf(c), key, listRaw); } catch (e) {
    const msg = scrubSecrets(e instanceof Error ? e.message : String(e), [key]).slice(0, 160);
    throw new Error(e instanceof Refused ? `${c.name} didn’t accept that key.` : `Couldn’t reach ${c.name} with that key: ${msg}`);
  }
  await store(id, { key });
  await logEvent(id, "connected", `${raw.length} tools listed`, [key]);
  await saveSnapshot(c, readToolList(raw));
  return { tools: raw.length };
}

/** Keeps the server's tool list as seen now (new tools arrive off) and notes when it was checked. */
async function saveSnapshot(c: CustomServer, live: CustomTool[]) {
  await updateCustom(c.id, { tools: live });
  await db().from("mcp_connections").update({ tools_checked_at: new Date().toISOString() }).eq("id", c.id);
}

export interface CustomCheckResult { ok: boolean; note: string; tools: number; turnedOff: string[] }

/**
 * The tool check for a custom server: the tools turned on must be exactly as they were when the
 * owner turned them on (name, description, inputs, read-only). Any difference pauses the server
 * until the owner looks at it and accepts it (`accept`). Runs before every run that uses the
 * server (slice 2), and from the server's page.
 */
export async function checkCustomServer(id: string, accept = false, o: { quiet?: boolean } = {}): Promise<CustomCheckResult> {
  const c = await getCustomServer(id);
  if (!c) throw new Error("That server isn't on Connections any more.");
  const r = await row(id);
  // accepting may clear a pause the tool check made, never one for a refused sign-in or the owner's own
  const toolsPause = !!r?.paused_at && (r.last_error ?? "").startsWith("the server ");
  const live = readToolList(await withSession(customProf(c), listRaw, { evenIfPaused: accept && toolsPause }));
  const now = new Date().toISOString();
  if (accept) {
    const a = acceptTools(c.toolsOn, live);
    await updateCustom(id, { tools: live, tools_on: a.on });
    await db().from("mcp_connections").update({ tools_checked_at: now, ...(toolsPause ? { paused_at: null, last_error: null } : {}), updated_at: now }).eq("id", id);
    await logEvent(id, "tools_accepted", a.turnedOff.length ? `accepted; turned off ${a.turnedOff.join(", ")}` : "accepted as they are now");
    return { ok: true, note: "", tools: live.length, turnedOff: a.turnedOff };
  }
  const note = customCheckNote(checkCustomTools(c.toolsOn, live));
  if (note) {
    // keep the list as the server has it now, so its page can show what changed next to what was accepted
    await updateCustom(id, { tools: live });
    await db().from("mcp_connections").update({ paused_at: now, last_error: `${note}. Look at the change, then accept it`, updated_at: now }).eq("id", id);
    await logEvent(id, "tools_changed", note);
    return { ok: false, note, tools: live.length, turnedOff: [] };
  }
  await saveSnapshot(c, live);
  // the check before every run is quiet when it passes, so the log keeps what matters
  if (!o.quiet) await logEvent(id, "tools_checked", `${Object.keys(c.toolsOn).length} turned-on tools as accepted, ${live.length} listed`);
  return { ok: true, note: "", tools: live.length, turnedOff: [] };
}

/**
 * Turns a tool on, with the name and line agents get and any pinned inputs, or off (`on` null).
 * Only a tool in the accepted list that only reads and takes plain inputs can be turned on, and
 * only while the server is connected and not paused. Turning a tool on grants it to nobody: that is
 * the builder's Tools step (slice 2).
 */
export async function setCustomTool(id: string, tool: string, on: { label: string; line: string; pins: Record<string, unknown> } | null): Promise<void> {
  const c = await getCustomServer(id);
  if (!c) throw new Error("That server isn't on Connections any more.");
  const next = { ...c.toolsOn };
  if (!on) {
    if (!next[tool]) return;
    delete next[tool];
    await updateCustom(id, { tools_on: next });
    if (c.seen?.[tool]) { const seen = { ...c.seen }; delete seen[tool]; await updateCustom(id, { seen }).catch(() => undefined); }
    await logEvent(id, "tool_off", tool);
    return;
  }
  const s = await mcpStatus(id);
  if (!s?.connected) throw new Error(`Connect ${c.name} first.`);
  if (s.paused) throw new Error(`${c.name} is paused. Sort that out first.`);
  const t = c.tools.find((x) => x.name === tool);
  if (!t) throw new Error("That tool isn’t in the server’s list. Tap Check tools now.");
  const why = cantTurnOn(t);
  if (why) throw new Error(why);
  const l = checkLabel(on.label);
  if ("problem" in l) throw new Error(l.problem);
  const ln = checkLine(on.line);
  if ("problem" in ln) throw new Error(ln.problem);
  const pins = checkPins(t.inputs, on.pins);
  if ("problem" in pins) throw new Error(pins.problem);
  const was = !!next[tool];
  // a goal number stays while its required inputs stay pinned
  const number = next[tool]?.number;
  next[tool] = { label: l.label, line: ln.line, pins: pins.pins, fingerprint: t.fingerprint };
  if (number && !unpinned(t, next[tool]).length) next[tool].number = number;
  await updateCustom(id, { tools_on: next });
  await logEvent(id, "tool_on", `${tool}${was ? " (edited)" : ""} as “${l.label}”${Object.keys(pins.pins).length ? `, pinned ${Object.keys(pins.pins).join(", ")}` : ""}`);
  // its numbers show for goals right away; a slow or failing reply only leaves them for the next refresh
  await sampleCustomNumbers(id, [tool]).catch(() => undefined);
}

/**
 * Finds the numbers for goals (goals from connector numbers slice 1): calls each turned-on tool that code can call on
 * its own (exactly as accepted, every required input pinned) with its pins only, no model, and keeps every plain number
 * in its reply on the server's row (`seen`). Only these tools, or all when `only` is left out. A tool that fails keeps
 * what was found before. Returns how many numbers were found and which tools couldn't be read.
 */
export async function sampleCustomNumbers(id: string, only?: readonly string[]): Promise<{ numbers: number; failed: string[] }> {
  const c = await getCustomServer(id);
  if (!c) throw new Error("That server isn't on Connections any more.");
  const seen: Record<string, SeenTool> = {};
  for (const [tool, prev] of Object.entries(c.seen ?? {})) if (c.toolsOn[tool]) seen[tool] = prev;
  const failed: string[] = [];
  const callable = Object.entries(c.toolsOn).filter(([tool, on]) => {
    const t = c.tools.find((x) => x.name === tool);
    return (!only || only.includes(tool)) && t && !cantTurnOn(t) && t.fingerprint === on.fingerprint && !unpinned(t, on).length;
  });
  await Promise.all(callable.map(async ([tool, on]) => {
    try { seen[tool] = { at: new Date().toISOString(), numbers: findNumbers(await callCustomToolData(id, tool, {})) }; }
    catch { failed.push(on.label); }
  }));
  try { await updateCustom(id, { seen }); } catch (e) {
    throw new Error(/seen/.test(e instanceof Error ? e.message : "") ? "The numbers column isn’t in Supabase yet: apply supabase/migrations/20270201090000_connector_numbers.sql." : e instanceof Error ? e.message : String(e));
  }
  return { numbers: Object.values(seen).reduce((s, t) => s + t.numbers.length, 0), failed };
}

// ---- Slice 2: agents call turned-on custom tools. Only core/tools/custom.ts calls these.

export interface CustomReady { id: string; server: CustomServer | null; ok: boolean; why: string }

/**
 * Before a run that uses custom servers: each must still be on Connections, connected and not
 * paused, and its tool check must pass right now. A server that fails any of these offers the run
 * none of its tools.
 */
export async function readyCustomServers(ids: readonly string[]): Promise<CustomReady[]> {
  return Promise.all([...new Set(ids)].map(async (id): Promise<CustomReady> => {
    try {
      const c = await getCustomServer(id);
      if (!c) return { id, server: null, ok: false, why: "it isn’t on Connections any more" };
      const s = await mcpStatus(id);
      if (!s?.connected) return { id, server: c, ok: false, why: `${c.name} isn’t connected` };
      if (s.paused) return { id, server: c, ok: false, why: `${c.name} is paused (${s.lastError ?? "its sign-in stopped working"})` };
      const chk = await checkCustomServer(id, false, { quiet: true });
      if (!chk.ok) return { id, server: c, ok: false, why: `${c.name} is paused: ${chk.note}` };
      return { id, server: (await getCustomServer(id)) ?? c, ok: true, why: "" };
    } catch (e) {
      return { id, server: null, ok: false, why: (e instanceof Error ? e.message : String(e)).slice(0, 200) };
    }
  }));
}

/**
 * One call to a turned-on custom tool, with the agent's checked inputs and the owner's pins laid
 * over them. The tool must still be on and exactly as accepted. The reply is the server's: text,
 * cut to the limit, for the runner to hand over as untrusted data.
 */
export async function callCustomTool(id: string, tool: string, checked: Record<string, string | number>): Promise<string> {
  return customReply(await callCustomToolData(id, tool, checked));
}

/** The same call, with the reply as the server sent it (parsed), for code that reads one field of it: a goal number. */
export async function callCustomToolData(id: string, tool: string, checked: Record<string, string | number>): Promise<unknown> {
  const c = await getCustomServer(id);
  if (!c) throw new Error("That server isn't on Connections any more.");
  const on = c.toolsOn[tool], t = c.tools.find((x) => x.name === tool);
  if (!on || !t) throw new Error(`${tool} isn't turned on for ${c.name}.`);
  if (cantTurnOn(t) || t.fingerprint !== on.fingerprint) throw new Error(`${c.name} changed ${tool}. Accept the change on Connections first.`);
  const a = customArgs(t.inputs, on.pins, checked);
  if ("problem" in a) throw new Error(`Input refused: ${a.problem}`);
  return traced("tool_call", { "operator.server": "custom", "operator.tool": tool, "operator.tool_kind": "custom" }, () => withSession(customProf(c), async (call) => {
    const out = toolPayload(await call("tools/call", { name: tool, arguments: a.args }));
    if ("error" in out) throw new Error(`${c.name} ${tool}: ${out.error.slice(0, 200)}`);
    return out.data;
  }));
}

const OWNER_PAUSE = "Paused by you";

/** The owner's own pause for every agent, and lifting it. Lifting never clears a pause for a refused sign-in or changed tools. */
export async function pauseCustom(id: string, paused: boolean): Promise<void> {
  const c = await getCustomServer(id);
  if (!c) throw new Error("That server isn't on Connections any more.");
  const r = await row(id);
  if (!r?.secret) throw new Error(`${c.name} isn’t connected.`);
  const now = new Date().toISOString();
  if (paused) {
    if (r.paused_at) return;
    await db().from("mcp_connections").update({ paused_at: now, last_error: OWNER_PAUSE, updated_at: now }).eq("id", id);
    await logEvent(id, "paused", "by you");
    return;
  }
  if (!r.paused_at) return;
  if (r.last_error !== OWNER_PAUSE) throw new Error(`${c.name} was paused because ${r.last_error ?? "its sign-in stopped working"}. Fix that instead.`);
  await db().from("mcp_connections").update({ paused_at: null, last_error: null, updated_at: now }).eq("id", id);
  await logEvent(id, "resumed", "by you");
}

/** Removes a custom server: the sign-in is cancelled where the server allows it and forgotten, then its row goes. The log stays. */
export async function removeCustomServer(id: string): Promise<{ revoked: boolean; note: string | null }> {
  const c = await getCustomServer(id);
  if (!c) throw new Error("That server isn't on Connections any more.");
  const r = await disconnectProf(customProf(c));
  const { error } = await db().from("mcp_custom_servers").delete().eq("id", id);
  if (error) throw new Error(error.message);
  return r;
}

// ---- The business's own Claude key (docs/tenancy.md, slice 8.1c). Not an MCP server: the key the
// runner calls the Claude API with. It lives in the vault like every other key, sealed with the
// org's data key, on a connection row of its own; only this file opens it.

export const CLAUDE_KEY_ID = "anthropic_key";
const looksLikeClaudeKey = (k: string) => /^sk-ant-[A-Za-z0-9_-]{20,300}$/.test(k);

/** Keeps the business's Claude key in the vault, after Anthropic confirms it works. Never echoed back, logged or shown. */
export async function saveClaudeKey(pasted: string): Promise<void> {
  if (!keys().current) throw new Error(VAULT_MISSING);
  const key = pasted.trim();
  if (!looksLikeClaudeKey(key)) throw new Error("That doesn't look like a Claude API key (it starts with sk-ant-).");
  let res: Response;
  try {
    res = await fetch("https://api.anthropic.com/v1/models?limit=1", { headers: { "x-api-key": key, "anthropic-version": "2023-06-01" }, cache: "no-store", redirect: "error", signal: AbortSignal.timeout(15_000) });
  } catch (e) { throw new Error(`Anthropic couldn't be reached to check the key: ${scrubSecrets(e instanceof Error ? e.message : String(e), [key]).slice(0, 120)}`); }
  if (res.status === 401 || res.status === 403) throw new Error("Anthropic didn't accept that key.");
  if (!res.ok) throw new Error(`Anthropic answered ${res.status} when checking the key. Try again in a minute.`);
  const now = new Date().toISOString();
  const { error } = await db().from("mcp_connections").upsert({ id: CLAUDE_KEY_ID, secret: await sealSecret({ key } satisfies KeySecret), connected_at: now, last_error: null, paused_at: null, updated_at: now }, { onConflict: "id" });
  if (error) throw new Error(missing(error.message) ? MCP_MISSING : error.message);
  await logEvent(CLAUDE_KEY_ID, "connected", "Claude API key", [key]);
}

/** Forgets the business's Claude key here. It keeps working at Anthropic until it is deleted there. */
export async function removeClaudeKey(): Promise<void> {
  const { error } = await db().from("mcp_connections").delete().eq("id", CLAUDE_KEY_ID);
  if (error) throw new Error(error.message);
  await logEvent(CLAUDE_KEY_ID, "disconnected");
}

/** Whether the business has its own Claude key here (not paused), without opening it. */
export async function hasClaudeKey(): Promise<boolean> {
  const r = await row(CLAUDE_KEY_ID).catch(() => null);
  return !!r?.secret && !r.paused_at;
}

/** The business's own Claude key, opened for one call; null when it has none or it is paused. Only integrations/anthropic.ts calls this. */
export async function claudeKey(): Promise<string | null> {
  const r = await row(CLAUDE_KEY_ID).catch(() => null);
  if (!r?.secret || r.paused_at) return null;
  const s = await readSecret<KeySecret>(CLAUDE_KEY_ID, r);
  return s?.key ?? null;
}

// ---- The business's own keys for other model providers (docs/agent-setup.md, "Models across providers").
// Same as the Claude key: sealed with the org's data key on a connection row of its own, checked with one
// read-only call that never follows a redirect, never echoed, logged or shown; only this file opens one.

/** Keeps a provider key in the vault, after the provider confirms it works. */
export async function saveModelKey(provider: ModelProvider, pasted: string): Promise<void> {
  if (!keys().current) throw new Error(VAULT_MISSING);
  const p = PROVIDER_BY_ID[provider];
  const read = readModelKey(p, pasted);
  if ("problem" in read) throw new Error(read.problem);
  const { key } = read;
  let res: Response;
  try {
    res = await fetch(p.check.url, { headers: { ...p.check.also, [p.check.header]: `${p.check.prefix}${key}` }, cache: "no-store", redirect: "error", signal: AbortSignal.timeout(15_000) });
  } catch (e) { throw new Error(`${p.name} couldn't be reached to check the key: ${scrubSecrets(e instanceof Error ? e.message : String(e), [key]).slice(0, 120)}`); }
  // the provider's own reason, scrubbed of the key, so a refusal says why (no credits, wrong kind of key)
  const said = res.ok ? "" : scrubSecrets(errorSaid(await res.json().catch(() => null)), [key]).slice(0, 200);
  const answer = checkAnswer(p, res.status, said);
  if ("problem" in answer) throw new Error(answer.problem);
  const now = new Date().toISOString();
  const { error } = await db().from("mcp_connections").upsert({ id: p.vaultId, secret: await sealSecret({ key } satisfies KeySecret), connected_at: now, last_error: null, paused_at: null, updated_at: now }, { onConflict: "id" });
  if (error) throw new Error(missing(error.message) ? MCP_MISSING : error.message);
  await logEvent(p.vaultId, "connected", `${p.name} API key`, [key]);
}

/** Forgets a provider key here. It keeps working at the provider until it is deleted there. */
export async function removeModelKey(provider: ModelProvider): Promise<void> {
  const id = PROVIDER_BY_ID[provider].vaultId;
  const { error } = await db().from("mcp_connections").delete().eq("id", id);
  if (error) throw new Error(error.message);
  await logEvent(id, "disconnected");
}

/** A provider key, opened for one call; null when the business has none or it is paused. Only integrations/llm.ts calls this. */
export async function modelKey(provider: ModelProvider): Promise<string | null> {
  const id = PROVIDER_BY_ID[provider].vaultId;
  const r = await row(id).catch(() => null);
  if (!r?.secret || r.paused_at) return null;
  const s = await readSecret<KeySecret>(id, r);
  return s?.key ?? null;
}

/** Pauses a provider key the provider refused during a run, so it isn't tried again until the owner pastes a new one. Only integrations/llm.ts calls this. */
export async function pauseModelKey(provider: ModelProvider, why: string, key: string): Promise<void> {
  await pause(PROVIDER_BY_ID[provider].vaultId, why, "refused", [key]);
}

/**
 * The AI Gateway's credit balance and what has been used, for its card on Connections (conductor ticket 1): one
 * read-only call on the business's own gateway key that never follows a redirect; null when there is no key, it is
 * paused, or Vercel doesn't answer in time. The budget on the key is set in Vercel and isn't read here.
 */
export async function gatewayCredits(): Promise<{ balance: number; used: number } | null> {
  const p = PROVIDER_BY_ID.gateway;
  const key = await modelKey("gateway");
  if (!key) return null;
  try {
    const res = await fetch(p.check.url, { headers: { [p.check.header]: `${p.check.prefix}${key}` }, cache: "no-store", redirect: "error", signal: AbortSignal.timeout(5_000) });
    if (!res.ok) return null;
    const j = await res.json() as { balance?: unknown; total_used?: unknown };
    const balance = Number(j.balance), used = Number(j.total_used);
    return Number.isFinite(balance) && Number.isFinite(used) ? { balance, used } : null;
  } catch { return null; }
}

/** Which provider keys are saved and not paused, read without opening any of them. */
export async function modelKeysReady(): Promise<Record<ModelProvider, boolean>> {
  const all = await mcpStatuses();
  return Object.fromEntries(MODEL_PROVIDERS.map((p) => [p.id, !!all[p.vaultId]?.connected && !all[p.vaultId]?.paused])) as Record<ModelProvider, boolean>;
}

// ---- Live events (docs/live-events.md, slice 1): each source's signing secret, sealed with the org's data
// key on a connection row of its own (core/event-rules.ts SOURCES), with the hook id beside it in plain
// settings: the hook id only says which address is this business's, the secret proves the sender. Only
// this file opens the secret, and only to check one event's signature; it is never shown, logged or sent.

/** Keeps a source's signing secret, and makes the hook address if there is none yet. Returns the hook id. */
export async function saveHookSecret(source: EventSource, pasted: string): Promise<string> {
  if (!keys().current) throw new Error(VAULT_MISSING);
  const s = SOURCE_BY_ID[source];
  const read = readSigningSecret(s, pasted);
  if ("problem" in read) throw new Error(read.problem);
  const r = await row(s.vaultId).catch(() => null);
  const hook = r?.settings?.hook && HOOK_ID.test(r.settings.hook) ? r.settings.hook : randomBytes(24).toString("base64url");
  const now = new Date().toISOString();
  const { error } = await db().from("mcp_connections").upsert({ id: s.vaultId, secret: await sealSecret({ key: read.key } satisfies KeySecret), settings: { hook }, connected_at: now, last_error: null, paused_at: null, updated_at: now }, { onConflict: "id" });
  if (error) throw new Error(missing(error.message) ? MCP_MISSING : error.message);
  await logEvent(s.vaultId, "connected", `${s.name} live events signing secret`, [read.key]);
  return hook;
}

/** Forgets a source's signing secret and its hook address: events sent to the old address are refused from now on. */
export async function removeHookSecret(source: EventSource): Promise<void> {
  const id = SOURCE_BY_ID[source].vaultId;
  const { error } = await db().from("mcp_connections").delete().eq("id", id);
  if (error) throw new Error(error.message);
  await logEvent(id, "disconnected");
}

export interface HookState { source: EventSource; connected: boolean; hook: string | null; connectedAt: string | null;
  /** Shopify (job starts slice 3): the store is connected through OPERATOR's Shopify app, whose own webhooks carry its events. */
  viaApp?: boolean }

/**
 * Makes a source's hook address before its secret is saved (job starts slice 3): Stripe, Mercury and WooCommerce ask for
 * the address first and only then give the secret. The row holds only the hook id; every event to it is refused (404)
 * until the secret is saved. Returns the hook id (the saved one when there is one).
 */
export async function makeHookAddress(source: EventSource): Promise<string> {
  const id = SOURCE_BY_ID[source].vaultId;
  const { data } = await db().from("mcp_connections").select("settings").eq("id", id).maybeSingle();
  const had = (data?.settings as { hook?: unknown } | undefined)?.hook;
  if (typeof had === "string" && HOOK_ID.test(had)) return had;
  const hook = randomBytes(24).toString("base64url");
  const { error } = await db().from("mcp_connections").upsert({ id, settings: { hook }, updated_at: new Date().toISOString() }, { onConflict: "id" });
  if (error) throw new Error(missing(error.message) ? MCP_MISSING : error.message);
  return hook;
}

/** Each source's live events state, read without opening any secret: a hook address may exist before its secret. */
export async function hookStates(): Promise<HookState[]> {
  const [{ data }, app] = await Promise.all([
    db().from("mcp_connections").select("id, settings, connected_at, paused_at, secret").in("id", SOURCES.map((s) => s.vaultId)),
    shopifyAppGrant().catch(() => null),
  ]);
  const rows = new Map((data ?? []).map((r) => [r.id as string, r]));
  return SOURCES.map((s) => {
    const r = rows.get(s.vaultId);
    const h = (r?.settings as { hook?: unknown } | undefined)?.hook;
    const hook = typeof h === "string" && HOOK_ID.test(h) ? h : null;
    const viaApp = s.id === "shopify" && !!app;
    return { source: s.id, connected: (!!r?.secret && !r.paused_at && !!hook) || viaApp, hook, connectedAt: (r?.connected_at as string | null) ?? null, ...(viaApp ? { viaApp } : {}) };
  });
}

/**
 * Whether an event sent to this business's hook address is real: the hook id is the saved one and the
 * signature checks out under the saved signing secret. Runs as the business (withOrg around it). Says
 * why not in words that name no secret.
 */
export async function checkHook(source: EventSource, hook: string, raw: string, headers: Record<string, string | null>, nowS = Math.floor(Date.now() / 1000)): Promise<{ ok: true } | { ok: false; status: number; why: string }> {
  const id = SOURCE_BY_ID[source].vaultId;
  const r = await row(id).catch(() => null);
  const saved = r?.settings?.hook;
  if (!r?.secret || !saved || !HOOK_ID.test(hook) || !sameId(saved, hook)) return { ok: false, status: 404, why: "No live events address like that here." };
  if (r.paused_at) return { ok: false, status: 410, why: "Live events from this service are paused." };
  const s = await withUseBy({ kind: "event" }, () => readSecret<KeySecret>(id, r));
  if (!s?.key) return { ok: false, status: 503, why: "The signing secret can’t be opened; paste it again on Connections." };
  const good = source === "shopify" ? shopifySigned(raw, headers["x-shopify-hmac-sha256"] ?? null, s.key)
    : source === "stripe" ? stripeSigned(raw, headers["stripe-signature"] ?? null, s.key, nowS)
    : source === "mercury" ? mercurySigned(raw, headers["mercury-signature"] ?? null, s.key, nowS)
    : wooSigned(raw, headers["x-wc-webhook-signature"] ?? null, s.key);
  return good ? { ok: true } : { ok: false, status: 400, why: "Bad signature." };
}

// ---- Claude tasks (docs/live-events.md): one routine per task, sealed on its own row

export interface RoutineState { connected: boolean; routine: string | null; paused: string | null; connectedAt: string | null }

/**
 * Seals a Claude task's token on its own vault row, bound to its agents row (docs/live-events.md, decided 2026-12-14).
 * Takes the Fire URL or the trig_ id; keeps only the id. A new token replaces the old one and lifts a pause.
 */
export async function saveRoutine(agentId: string, routine: unknown, token: unknown): Promise<void> {
  if (!keys().current) throw new Error(VAULT_MISSING);
  const read = readRoutine(routine, token);
  if ("problem" in read) throw new Error(read.problem);
  const id = routineVaultId(agentId);
  const now = new Date().toISOString();
  const { error } = await db().from("mcp_connections").upsert({ id, secret: await sealSecret({ key: read.token } satisfies KeySecret), settings: { agent: agentId, routine: read.routine }, connected_at: now, last_error: null, paused_at: null, updated_at: now }, { onConflict: "id" });
  if (error) throw new Error(missing(error.message) ? MCP_MISSING : error.message);
  await logEvent(id, "connected", `Claude task ${read.routine}`, [read.token]);
}

/** Every Claude task's routine state in one query, by agent id, read without opening a token. */
export async function routineStates(agentIds: readonly string[]): Promise<Record<string, RoutineState>> {
  const out: Record<string, RoutineState> = {};
  if (!agentIds.length) return out;
  const ids = agentIds.map(routineVaultId);
  const { data, error } = await db().from("mcp_connections").select("id, secret, settings, connected_at, last_error, paused_at").in("id", ids);
  if (error) throw new Error(missing(error.message) ? MCP_MISSING : error.message);
  for (const a of agentIds) {
    const r = (data ?? []).find((x) => x.id === routineVaultId(a)) as Row | undefined;
    out[a] = r?.secret && r.settings?.agent === a ? { connected: true, routine: r.settings?.routine ?? null, paused: r.paused_at ? (r.last_error ?? "Paused.") : null, connectedAt: r.connected_at } : { connected: false, routine: null, paused: null, connectedAt: null };
  }
  return out;
}

/** Forgets a linked agent's routine token. OPERATOR can't fire it from now on. */
export async function removeRoutine(agentId: string): Promise<void> {
  const id = routineVaultId(agentId);
  const { error } = await db().from("mcp_connections").delete().eq("id", id);
  if (error) throw new Error(error.message);
  await logEvent(id, "disconnected");
}

/** A linked agent's routine, read without opening the token. */
export async function routineState(agentId: string): Promise<RoutineState> {
  const r = await row(routineVaultId(agentId)).catch(() => null);
  if (!r?.secret || r.settings?.agent !== agentId) return { connected: false, routine: null, paused: null, connectedAt: null };
  return { connected: true, routine: r.settings?.routine ?? null, paused: r.paused_at ? (r.last_error ?? "Paused.") : null, connectedAt: r.connected_at };
}

/**
 * Fires a linked agent's routine with a note written in code (core/routine-rules.ts fireNote). Retries only
 * what afterFire allows (a 429 with a short Retry-After, a 503, once); a refused token pauses the routine
 * until the owner pastes a new one. Returns the session, or why there is none, in words that name no secret.
 */
export async function fireRoutine(agentId: string, text: string): Promise<{ session: { id: string; url: string } } | { problem: string; mayHaveStarted?: boolean }> {
  const id = routineVaultId(agentId);
  const r = await row(id);
  if (!r?.secret || r.settings?.agent !== agentId || !r.settings?.routine) return { problem: `Its Claude task isn’t connected: paste its Fire URL and token ${TASK_PLACE}.` };
  if (r.paused_at) return { problem: `Its Claude task is paused: ${r.last_error ?? `paste a new token ${TASK_PLACE}`}.` };
  const s = await readSecret<KeySecret>(id, r);
  if (!s?.key) return { problem: `The task’s token can’t be opened; paste it again ${TASK_PLACE}.` };
  for (let attempt = 0; attempt < 2; attempt++) {
    let a: Awaited<ReturnType<typeof postFire>>;
    try { a = await postFire(r.settings.routine, s.key, text); }
    catch (e) { return { problem: `Claude couldn’t be reached: ${scrubSecrets(e instanceof Error ? e.message : String(e), [s.key]).slice(0, 160)}. The session may have started.`, mayHaveStarted: true }; }
    const next = afterFire(a.status, a.retryAfter, attempt);
    if (next.kind === "ok") return a.session ? { session: a.session } : { problem: "Claude started a session but its answer didn’t name it.", mayHaveStarted: true };
    if (next.kind === "refused") { await pause(id, `Claude refused the task’s token. Generate a new one on claude.ai and paste it ${TASK_PLACE}.`, "refused", [s.key]); return { problem: "Claude refused the task’s token; the task is paused until a new one is pasted." }; }
    if (next.kind === "fail") return { problem: next.why, mayHaveStarted: a.status >= 500 };
    await new Promise((res) => setTimeout(res, next.waitMs));
  }
  return { problem: "Claude was busy twice in a row. Try again later." };
}
