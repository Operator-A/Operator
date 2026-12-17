import "server-only";
// The Supabase client, server only, scoped to the current org (core/tenancy.ts, docs/tenancy.md).
// This is the only file that makes a Supabase client (lint enforces it).
//
// Slice 2b: with SUPABASE_SIGNING_KEY and SUPABASE_PUBLISHABLE_KEY set, tables are read and written
// with a short-lived token for the current org, so the database itself refuses another org's rows
// (20261204090000_org_policies.sql). Without them, tables use the service role, as before; the
// code's scoping applies either way. Files (storage) stay on the service role until slice 4.
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { env } from "@/core/env";
import { REFRESH_MS, orgToken, parseSigningKey, type SigningKey } from "@/core/org-token";
import { orgId, scopeClient } from "@/core/tenancy";
import { overFloor, type PatternRow } from "@/core/brain-floor";
import "@/core/request-org";

let client: SupabaseClient | null = null;
let scoped: SupabaseClient | null = null;
let signing: SigningKey | null | undefined;
const orgClients = new Map<string, SupabaseClient>();
const tokens = new Map<string, { token: string; exp: number }>();

/** Whether the database lock is on: the signing key and the publishable key are both set and the key reads. */
export function dbLock(): { on: boolean; problem?: string } {
  if (signing === undefined) {
    signing = null;
    if (env.supabaseSigningKey || env.supabasePublishableKey) {
      if (!env.supabaseSigningKey || !env.supabasePublishableKey) return { on: false, problem: `${env.supabaseSigningKey ? "SUPABASE_PUBLISHABLE_KEY" : "SUPABASE_SIGNING_KEY"} isn’t set, so the lock is off.` };
      try { signing = parseSigningKey(env.supabaseSigningKey); } catch (e) { console.error("[db] lock off:", e instanceof Error ? e.message : e); return { on: false, problem: e instanceof Error ? e.message : String(e) }; }
    }
  }
  return { on: !!signing };
}

function tokenFor(orgId: string): string {
  const t = tokens.get(orgId);
  if (t && t.exp - Date.now() > REFRESH_MS) return t.token;
  const fresh = orgToken(signing!, orgId);
  tokens.set(orgId, fresh);
  return fresh.token;
}

/** The client an org's tables go through: its own token, so the database holds it to that org. */
function tablesFor(orgId: string): SupabaseClient {
  let c = orgClients.get(orgId);
  if (!c) {
    c = createClient(env.supabaseUrl!, env.supabasePublishableKey!, { auth: { persistSession: false }, accessToken: async () => tokenFor(orgId) });
    orgClients.set(orgId, c);
  }
  return c;
}

export function db(): SupabaseClient {
  if (!env.supabaseUrl || !env.supabaseServiceKey) throw new Error("SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY must be set");
  client ??= createClient(env.supabaseUrl, env.supabaseServiceKey, { auth: { persistSession: false } });
  // the org is read on every from(), so one wrapper serves every org
  scoped ??= scopeClient(client, dbLock().on ? tablesFor : undefined);
  return scoped;
}

/**
 * Supabase Auth, for sign-in only (docs/tenancy.md, slice 2): emailing a link, checking its code,
 * and making the auth user of an invited member. A fresh client each call, kept apart from db(), so
 * a sign-in can never swap db()'s service key for a person's token. Only `.auth` is handed out:
 * no table can be reached through it.
 */
export function authApi(): SupabaseClient["auth"] {
  if (!env.supabaseUrl || !env.supabaseServiceKey) throw new Error("SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY must be set");
  return createClient(env.supabaseUrl, env.supabaseServiceKey, { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } }).auth;
}

/**
 * Every org's id, for the scheduler (/api/dispatch, docs/tenancy.md slice 3), which then works as
 * each org in turn with withOrg. The only read across orgs: ids only, on the service role, since an
 * org's own token reaches only its own row.
 */
export async function allOrgIds(): Promise<string[]> {
  if (!env.supabaseUrl || !env.supabaseServiceKey) throw new Error("SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY must be set");
  client ??= createClient(env.supabaseUrl, env.supabaseServiceKey, { auth: { persistSession: false } });
  const { data, error } = await client.from("orgs").select("id").order("created_at");
  if (error) throw new Error(error.message);
  return (data ?? []).map((r) => r.id as string);
}

/**
 * The shared brain's totals across businesses (docs/shared-brain.md, card 231): the one read across orgs
 * beyond their ids. brain_patterns() returns a pattern only when at least 5 businesses that allow
 * sharing have it, and never a row, name, text or amount from one business. Only
 * core/shared-brain.ts calls this (check:brain enforces it), on the service role: an org's own token can't
 * call the function. overFloor drops anything under the floor again in code.
 */
export async function brainPatterns(): Promise<PatternRow[]> {
  if (!env.supabaseUrl || !env.supabaseServiceKey) throw new Error("SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY must be set");
  client ??= createClient(env.supabaseUrl, env.supabaseServiceKey, { auth: { persistSession: false } });
  const { data, error } = await client.rpc("brain_patterns");
  if (error) throw new Error(error.message);
  return overFloor(((data ?? []) as PatternRow[]).map((r) => ({ ...r, orgs: Number(r.orgs), hits: Number(r.hits), num: r.num === null ? null : Number(r.num), den: r.den === null ? null : Number(r.den) })));
}

/**
 * Which business a store's Shopify app webhook belongs to (one-click Shopify connect slice 2, docs/shopify-connect.md):
 * org_for_shop() returns only an org id, and only when exactly one business has that store connected through
 * OPERATOR's Shopify app. Like allOrgIds, it reads no row. Only /api/shopify/webhooks calls it (check:shopify-webhooks).
 */
export async function orgForShop(shop: string): Promise<string | null> {
  if (!env.supabaseUrl || !env.supabaseServiceKey) throw new Error("SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY must be set");
  client ??= createClient(env.supabaseUrl, env.supabaseServiceKey, { auth: { persistSession: false } });
  const { data, error } = await client.rpc("org_for_shop", { p_shop: shop });
  if (error) throw new Error(error.message);
  return typeof data === "string" && /^[0-9a-f-]{36}$/.test(data) ? data : null;
}

/**
 * Who a Telegram chat is linked to (channels, docs/channels.md): member_for_chat() returns only (org id, member id)
 * pairs, at most 20, and no other column. Only the Telegram hook calls it, for /stop, which unlinks that chat
 * everywhere (check:channels). Like orgForShop, it reads no row of any business.
 */
export async function membersForChat(kind: string, chat: string): Promise<{ org: string; member: string }[]> {
  if (!env.supabaseUrl || !env.supabaseServiceKey) throw new Error("SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY must be set");
  client ??= createClient(env.supabaseUrl, env.supabaseServiceKey, { auth: { persistSession: false } });
  const { data, error } = await client.rpc("member_for_chat", { p_kind: kind, p_chat: chat });
  if (error) throw new Error(error.message);
  const ID = /^[0-9a-f-]{36}$/;
  return ((data ?? []) as { org_id: unknown; member_id: unknown }[])
    .filter((r) => typeof r.org_id === "string" && ID.test(r.org_id) && typeof r.member_id === "string" && ID.test(r.member_id))
    .map((r) => ({ org: r.org_id as string, member: r.member_id as string }));
}

/**
 * Shopify's privacy requests (slice 2): the current business's records that mention a customer or their orders,
 * counted per table, and with `apply` those ids replaced by "[redacted]". Always the org the job runs as, never one
 * a caller names; shopify_redact() touches only that org's rows. Only core/shopify-privacy.ts calls it.
 */
export async function shopifyRedact(ids: readonly string[], apply: boolean): Promise<{ tbl: string; n: number }[]> {
  if (!env.supabaseUrl || !env.supabaseServiceKey) throw new Error("SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY must be set");
  client ??= createClient(env.supabaseUrl, env.supabaseServiceKey, { auth: { persistSession: false } });
  const { data, error } = await client.rpc("shopify_redact", { p_org: await orgId(), p_ids: [...ids], p_apply: apply });
  if (error) throw new Error(error.message);
  return ((data ?? []) as { tbl: string; n: number | string }[]).map((r) => ({ tbl: String(r.tbl), n: Number(r.n) }));
}

/**
 * Makes a new org's row (core/install.ts newOrg), on the service role: orgs are never written
 * through db(), and a new org has no token of its own yet. Returns the new org's id.
 */
export async function createOrgRow(slug: string, name: string): Promise<string> {
  if (!env.supabaseUrl || !env.supabaseServiceKey) throw new Error("SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY must be set");
  client ??= createClient(env.supabaseUrl, env.supabaseServiceKey, { auth: { persistSession: false } });
  const { data, error } = await client.from("orgs").insert({ slug, name }).select("id").single();
  if (error) throw new Error(/duplicate|unique/i.test(error.message) ? `An org called ${slug} already exists.` : error.message);
  return data.id as string;
}

/**
 * Saves an org's own words on its row (core/business.ts, Settings), on the service role, since
 * orgs are never written through db(). Only the name, the about line and the owner's name.
 */
export async function updateOrgRow(orgId: string, fields: { name: string; about: string | null; owner_name: string | null }): Promise<void> {
  if (!env.supabaseUrl || !env.supabaseServiceKey) throw new Error("SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY must be set");
  client ??= createClient(env.supabaseUrl, env.supabaseServiceKey, { auth: { persistSession: false } });
  const { name, about, owner_name } = fields;
  const { error } = await client.from("orgs").update({ name, about, owner_name }).eq("id", orgId);
  if (error) throw new Error(/about|owner_name/.test(error.message) ? "The org profile migration (20261210090000_org_profile.sql) isn’t applied yet." : error.message);
}

/**
 * Removing a business (docs/tenancy.md "Removing a business", decided 2026-12-16), on the service role: an org's own
 * token can't call these. Only core/remove-business.ts calls them (check:remove-business), for an owner of the admin
 * business. The target is always named by id; these read no other business's rows.
 */
export async function orgRowName(orgId: string): Promise<string | null> {
  if (!env.supabaseUrl || !env.supabaseServiceKey) throw new Error("SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY must be set");
  client ??= createClient(env.supabaseUrl, env.supabaseServiceKey, { auth: { persistSession: false } });
  const { data, error } = await client.from("orgs").select("name").eq("id", orgId).maybeSingle();
  if (error) throw new Error(error.message);
  return data ? String((data as { name: string | null }).name ?? "") : null;
}

/** The stored files of one business (business_files): names under its id, and the paths its rows name. */
export async function businessFiles(orgId: string): Promise<{ bucket: string; name: string }[]> {
  if (!env.supabaseUrl || !env.supabaseServiceKey) throw new Error("SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY must be set");
  client ??= createClient(env.supabaseUrl, env.supabaseServiceKey, { auth: { persistSession: false } });
  const { data, error } = await client.rpc("business_files", { p_org: orgId });
  if (error) throw new Error(/business_files/.test(error.message) ? "The remove-a-business migration (20270313090000_remove_business.sql) isn’t applied yet." : error.message);
  return ((data ?? []) as { bucket: unknown; name: unknown }[]).map((r) => ({ bucket: String(r.bucket ?? ""), name: String(r.name ?? "") }));
}

/** Deletes stored files, one bucket's list at a time. */
export async function removeStoredFiles(bucket: string, names: readonly string[]): Promise<void> {
  if (!env.supabaseUrl || !env.supabaseServiceKey) throw new Error("SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY must be set");
  client ??= createClient(env.supabaseUrl, env.supabaseServiceKey, { auth: { persistSession: false } });
  if (!names.length) return;
  const { error } = await client.storage.from(bucket).remove([...names]);
  if (error) throw new Error(error.message);
}

/** Deletes every row of one business and its orgs row (remove_business), in one transaction; counts per table. */
export async function removeBusinessRows(orgId: string, name: string): Promise<{ tbl: string; n: number }[]> {
  if (!env.supabaseUrl || !env.supabaseServiceKey) throw new Error("SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY must be set");
  client ??= createClient(env.supabaseUrl, env.supabaseServiceKey, { auth: { persistSession: false } });
  const { data, error } = await client.rpc("remove_business", { p_org: orgId, p_name: name });
  if (error) throw new Error(/remove_business\(/.test(error.message) ? "The remove-a-business migration (20270313090000_remove_business.sql) isn’t applied yet." : error.message);
  return ((data ?? []) as { tbl: unknown; n: unknown }[]).map((r) => ({ tbl: String(r.tbl), n: Number(r.n) }));
}

/** Every business on this deployment, one line each (admin_businesses): id, name, made, people, last active, first owner, and whether `email` is a member. */
export async function adminBusinesses(email: string): Promise<{ id: string; name: string; createdAt: string; people: number; lastActive: string | null; ownerEmail: string | null; mine: boolean }[]> {
  if (!env.supabaseUrl || !env.supabaseServiceKey) throw new Error("SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY must be set");
  client ??= createClient(env.supabaseUrl, env.supabaseServiceKey, { auth: { persistSession: false } });
  const { data, error } = await client.rpc("admin_businesses", { p_email: email });
  if (error) throw new Error(/admin_businesses/.test(error.message) ? "The businesses list migration (20270314090000_admin_businesses.sql) isn’t applied yet." : error.message);
  return ((data ?? []) as Record<string, unknown>[]).map((r) => ({
    id: String(r.id), name: String(r.name ?? ""), createdAt: String(r.created_at ?? ""), people: Number(r.people ?? 0),
    lastActive: r.last_active ? String(r.last_active) : null, ownerEmail: r.owner_email ? String(r.owner_email) : null, mine: r.mine === true,
  }));
}

/** How many rows one business has per table (business_size), for the confirm page. Counts only. */
export async function businessSize(orgId: string): Promise<{ tbl: string; n: number }[]> {
  if (!env.supabaseUrl || !env.supabaseServiceKey) throw new Error("SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY must be set");
  client ??= createClient(env.supabaseUrl, env.supabaseServiceKey, { auth: { persistSession: false } });
  const { data, error } = await client.rpc("business_size", { p_org: orgId });
  if (error) throw new Error(/business_size/.test(error.message) ? "The businesses list migration (20270314090000_admin_businesses.sql) isn’t applied yet." : error.message);
  return ((data ?? []) as { tbl: unknown; n: unknown }[]).map((r) => ({ tbl: String(r.tbl), n: Number(r.n) }));
}

export interface Membership { memberId: string; orgId: string; orgName: string; role: string; userId: string | null; addedBy: string | null; createdAt: string | null }

/**
 * Every membership an email address has, across orgs, for sign-in only (docs/tenancy.md, slice
 * 8.1): which businesses a verified address may open. On the service role, since sign-in comes
 * before any org is chosen. Returns ids, the role and the org's name, never the org's data; and, of the address's own
 * membership rows, who added them and when (business switcher slice 2 counts the businesses an address made).
 */
export async function membershipsOf(email: string): Promise<Membership[]> {
  if (!env.supabaseUrl || !env.supabaseServiceKey) throw new Error("SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY must be set");
  client ??= createClient(env.supabaseUrl, env.supabaseServiceKey, { auth: { persistSession: false } });
  const { data, error } = await client.from("members").select("id, org_id, role, user_id, added_by, created_at").eq("email", email);
  if (error) throw new Error(error.message);
  const rows = (data ?? []) as { id: string; org_id: string; role: string; user_id: string | null; added_by: string | null; created_at: string | null }[];
  if (!rows.length) return [];
  const orgs = await client.from("orgs").select("id, name").in("id", [...new Set(rows.map((r) => r.org_id))]);
  if (orgs.error) throw new Error(orgs.error.message);
  const names = new Map(((orgs.data ?? []) as { id: string; name: string | null }[]).map((o) => [o.id, o.name ?? ""]));
  return rows.map((r) => ({ memberId: r.id, orgId: r.org_id, orgName: names.get(r.org_id) || "Your business", role: r.role, userId: r.user_id, addedBy: r.added_by, createdAt: r.created_at }));
}

/**
 * Supabase Auth for Sign in with Google (docs/tenancy.md, slice 8.1): a fresh client whose PKCE
 * verifier lives in `store`, which the caller keeps in a short-lived httpOnly cookie between
 * sending the person to Google and their return. Only `.auth` is handed out, as with authApi().
 */
export function authFlow(store: Record<string, string>): SupabaseClient["auth"] {
  if (!env.supabaseUrl || !env.supabaseServiceKey) throw new Error("SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY must be set");
  const storage = { getItem: (k: string) => store[k] ?? null, setItem: (k: string, v: string) => { store[k] = v; }, removeItem: (k: string) => { delete store[k]; } };
  return createClient(env.supabaseUrl, env.supabaseServiceKey, { auth: { flowType: "pkce", storage, persistSession: true, autoRefreshToken: false, detectSessionInUrl: false } }).auth;
}

let googleOn: { on: boolean; at: number } | null = null;
/** Whether Google is turned on as a sign-in provider in this Supabase project (read from its public settings, kept 5 minutes). */
export async function googleSignInOn(): Promise<boolean> {
  if (googleOn && Date.now() - googleOn.at < 5 * 6e4) return googleOn.on;
  if (!env.supabaseUrl || !env.supabaseServiceKey) return false;
  let on = false;
  try {
    const res = await fetch(`${env.supabaseUrl}/auth/v1/settings`, { headers: { apikey: env.supabaseServiceKey }, cache: "no-store", redirect: "error", signal: AbortSignal.timeout(5000) });
    on = res.ok && (await res.json() as { external?: { google?: boolean } }).external?.google === true;
  } catch { on = false; }
  googleOn = { on, at: Date.now() };
  return on;
}
