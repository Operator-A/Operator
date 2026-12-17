// Instagram (Instagram and TikTok slice 1, docs/mcp-everywhere.md "Instagram"). Pure, so `npm run check:social`
// and `npm run check:mcp` can test it.
//
// Our own server (integrations/instagram-server.ts) over Meta's "Instagram API with Instagram Login": the business
// signs in with its Instagram professional account (no Facebook Page needed) through OPERATOR's Meta app, whose
// Instagram product has its own app id and secret (INSTAGRAM_APP_ID, INSTAGRAM_APP_SECRET). One sign-in for agents:
// - "Instagram" (reads only): the account's own posts and their numbers, new comments on them, and conversations
//   people started in the last day. Reading comments and messages takes Instagram's manage_comments and
//   manage_messages permissions, which could also reply; our server has no reply, hide, publish or delete call,
//   and none may be added to the read profile (check:social fails on one). Replies and posts come later as gateway
//   action types on their own sign-ins.
// Everything people wrote (captions, comments, messages, handles) is untrusted: cut here, never a recipient, URL,
// product or category. Every number is counted here. The host is fixed (graph.instagram.com, one pinned version)
// and requests never follow redirects.

export const IG_HOST = "https://graph.instagram.com";
export const IG_VERSION = "v25.0";
export const IG_API = `${IG_HOST}/${IG_VERSION}`;
export const IG_TOOLS = ["instagram_account", "instagram_posts", "instagram_comments", "instagram_messages"] as const;
export type IgTool = (typeof IG_TOOLS)[number];

/** The permissions the read sign-in asks for. */
export const IG_READ_PERMS = ["instagram_business_basic", "instagram_business_manage_comments", "instagram_business_manage_messages"] as const;
/**
 * Every permission an Instagram sign-in may hold. Instagram grants permissions to a person and an app, so once a later
 * sign-in (replies, posts) is connected the read sign-in may list them too: there our server is the limit. Anything
 * else refuses the sign-in.
 */
export const IG_ALLOWED_PERMS = [...IG_READ_PERMS, "instagram_business_content_publish"] as const;

/** Business Login for Instagram's fixed addresses. No revoke address: a person removes the app in Instagram's settings. */
export const IG_AUTH = {
  authorization_endpoint: "https://www.instagram.com/oauth/authorize",
  token_endpoint: "https://api.instagram.com/oauth/access_token",
  exchange: `${IG_HOST}/access_token`,
  refresh: `${IG_HOST}/refresh_access_token`,
} as const;

/** Where the owner says yes: the profile's permissions only, Instagram's own sign-in (no Facebook option), asked every time. */
export function igAuthorizeUrl(o: { clientId: string; redirectUri: string; state: string; scopes: readonly string[] }): string {
  const u = new URL(IG_AUTH.authorization_endpoint);
  u.searchParams.set("client_id", o.clientId);
  u.searchParams.set("redirect_uri", o.redirectUri);
  u.searchParams.set("response_type", "code");
  u.searchParams.set("scope", o.scopes.join(","));
  u.searchParams.set("state", o.state);
  u.searchParams.set("enable_fb_login", "false");
  u.searchParams.set("force_reauth", "true");
  return u.toString();
}

/** Instagram adds "#_" to the code on its redirect; a browser usually drops it, but not always. */
export const igCode = (code: string) => code.replace(/#_$/, "");

/** The short sign-in Instagram hands over for a code: wrapped in a data list, or flat in older replies. */
export function readIgShortToken(j: unknown): { accessToken: string; userId: string; permissions: string[] | null } | null {
  const o = obj(j);
  const d = Array.isArray(o.data) ? obj(o.data[0]) : o;
  if (typeof d.access_token !== "string" || !d.access_token) return null;
  const perms = typeof d.permissions === "string" ? d.permissions.split(/[,\s]+/).filter(Boolean) : Array.isArray(d.permissions) ? (d.permissions as unknown[]).filter((p): p is string => typeof p === "string") : null;
  return { accessToken: d.access_token, userId: String(d.user_id ?? ""), permissions: perms };
}

/** Why a sign-in can't be kept, from what Instagram said it granted, or null. */
export function igPermissionProblem(granted: readonly string[] | null, need: readonly string[]): string | null {
  if (!granted) return "Instagram didn't say what it granted";
  const missing = need.filter((p) => !granted.includes(p));
  if (missing.length) return `this sign-in wasn't granted ${missing.join(", ")} (leave every box ticked on Instagram's page)`;
  const extra = granted.filter((p) => !(IG_ALLOWED_PERMS as readonly string[]).includes(p));
  if (extra.length) return `this sign-in holds more than it needs: ${extra.join(", ")}. Remove OPERATOR in Instagram (Settings, Website permissions, Apps and websites) and connect again`;
  return null;
}

/** Long sign-ins last about 60 days. Renew when fewer than this many days are left (Instagram allows it once the sign-in is a day old). */
export const IG_RENEW_DAYS = 10;
/** Whether a long sign-in should be renewed now: inside the last IG_RENEW_DAYS, still valid. */
export const igShouldRenew = (expiresAt: number | null, now: number) => expiresAt != null && expiresAt > now && expiresAt - now < IG_RENEW_DAYS * 86_400_000;

/** Only professional accounts can use this API. */
export const IG_ACCOUNT_TYPES = ["BUSINESS", "MEDIA_CREATOR"] as const;
export const igIdOk = (s: unknown): s is string => typeof s === "string" && /^\d{1,30}$/.test(s);
/** Conversation ids are opaque base64-like strings. */
export const igConvIdOk = (s: unknown): s is string => typeof s === "string" && /^[A-Za-z0-9_=-]{8,200}$/.test(s);

export const MAX_POSTS = 25;
export const INSIGHT_POSTS = 10;
export const MAX_COMMENT_POSTS = 10;
export const MAX_COMMENTS = 50;
export const MAX_CONVERSATIONS = 10;
export const MAX_MESSAGES = 10;
export const MAX_DAYS = 30;
export const TEXT_MAX = 500;
/** Meta's messaging window: a business may answer a person for 24 hours after that person's last message. */
export const WINDOW_HOURS = 24;

export const ACCOUNT_FIELDS = ["user_id", "username", "name", "account_type", "followers_count", "follows_count", "media_count"] as const;
export const MEDIA_FIELDS = ["id", "caption", "media_type", "media_product_type", "permalink", "timestamp", "like_count", "comments_count"] as const;
export const INSIGHT_METRICS = ["reach", "views", "saved", "shares"] as const;
export const COMMENT_FIELDS = "id,text,timestamp,username,like_count,replies{id,username,timestamp}";

/** The fixed GET paths the server may use; every id is checked first. */
export const igPaths = {
  me: () => `/me?fields=${ACCOUNT_FIELDS.join(",")}`,
  media: (limit: number) => `/me/media?fields=${MEDIA_FIELDS.join(",")}&limit=${limit}`,
  insights: (media: string) => `/${media}/insights?metric=${INSIGHT_METRICS.join(",")}`,
  comments: (media: string) => `/${media}/comments?fields=${encodeURIComponent(COMMENT_FIELDS)}&limit=50`,
  conversations: () => `/me/conversations?platform=instagram&fields=id,updated_time&limit=25`,
  messages: (conv: string) => `/${conv}?fields=${encodeURIComponent(`messages.limit(${MAX_MESSAGES}){id,created_time,from,message}`)}`,
};

export type IgArgs =
  | { tool: "instagram_account" }
  | { tool: "instagram_posts"; limit: number }
  | { tool: "instagram_comments"; days: number; unanswered: boolean }
  | { tool: "instagram_messages" };

/** A read tool's input, checked again on our server. Anything not named here is refused. */
export function checkIgArgs(tool: string, raw: unknown): IgArgs | { problem: string } {
  const a = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const allowed: Record<string, string[]> = { instagram_account: [], instagram_posts: ["limit"], instagram_comments: ["days", "unanswered"], instagram_messages: [] };
  if (!(tool in allowed)) return { problem: `${tool || "that"} isn't an Instagram read tool` };
  const extra = Object.keys(a).filter((k) => !allowed[tool].includes(k));
  if (extra.length) return { problem: `unknown input: ${extra.join(", ")}` };
  if (tool === "instagram_account" || tool === "instagram_messages") return { tool };
  if (tool === "instagram_posts") {
    const limit = a.limit === undefined ? 12 : Number(a.limit);
    if (!Number.isInteger(limit) || limit < 1 || limit > MAX_POSTS) return { problem: `limit is a whole number from 1 to ${MAX_POSTS}` };
    return { tool, limit };
  }
  const days = a.days === undefined ? 7 : Number(a.days);
  if (!Number.isInteger(days) || days < 1 || days > MAX_DAYS) return { problem: `days is a whole number from 1 to ${MAX_DAYS}` };
  if (a.unanswered !== undefined && typeof a.unanswered !== "boolean") return { problem: "unanswered is true or false" };
  return { tool: "instagram_comments", days, unanswered: a.unanswered !== false };
}

/** People's words, cut and on one line: untrusted, shown as data only. */
export const said = (v: unknown, max = TEXT_MAX) => (typeof v === "string" ? v.replace(/[\u0000-\u001f\u007f]+/g, " ").replace(/\s+/g, " ").trim().slice(0, max) : "");
/** A handle is letters, digits, dots and underscores; anything else is dropped. */
export const handle = (v: unknown) => (typeof v === "string" ? v.replace(/[^A-Za-z0-9._]/g, "").slice(0, 30) : "");

export interface IgAccount { id: string; username: string; name: string; type: string; followers: number; following: number; posts: number }
export function readIgAccount(j: unknown): IgAccount | null {
  const o = obj(j);
  const id = String(o.user_id ?? o.id ?? "");
  if (!igIdOk(id) || !handle(o.username)) return null;
  return { id, username: handle(o.username), name: said(o.name, 80), type: said(o.account_type, 20).toUpperCase(), followers: num(o.followers_count), following: num(o.follows_count), posts: num(o.media_count) };
}

export interface IgPost { id: string; kind: string; at: string; caption: string; link: string | null; likes: number; comments: number; reach: number | null; views: number | null; saves: number | null; shares: number | null; engagement_rate: number | null }

/** Instagram's own permalink for a post, only on instagram.com, else null. */
const permalink = (v: unknown): string | null => {
  if (typeof v !== "string") return null;
  try { const u = new URL(v); return u.protocol === "https:" && (u.hostname === "www.instagram.com" || u.hostname === "instagram.com") ? `https://www.instagram.com${u.pathname}`.slice(0, 120) : null; } catch { return null; }
};

/** One post's insights reply as numbers by metric name; a metric Instagram didn't give stays null. */
export function readIgInsights(j: unknown): Record<string, number> {
  const out: Record<string, number> = {};
  for (const r of arr(obj(j).data)) {
    const x = obj(r);
    const name = typeof x.name === "string" ? x.name : "";
    if (!(INSIGHT_METRICS as readonly string[]).includes(name)) continue;
    const v = arr(x.values)[0];
    const total = obj(x.total_value).value;
    const n = typeof total === "number" ? total : obj(v).value;
    if (typeof n === "number" && Number.isFinite(n)) out[name] = n;
  }
  return out;
}

const pct = (a: number, b: number) => (b > 0 ? Math.round((a / b) * 10_000) / 100 : null);

/**
 * Posts with their numbers, newest first. Engagement rate is (likes + comments + saves + shares) / reach, in percent,
 * worked out here, or null when reach wasn't read.
 */
export function readIgPosts(raw: readonly unknown[], insights: ReadonlyMap<string, Record<string, number>>): { posts: IgPost[]; totals: { posts: number; likes: number; comments: number; reach: number; average_engagement_rate: number | null } } {
  const posts: IgPost[] = [];
  for (const r of raw) {
    const x = obj(r);
    if (!igIdOk(x.id)) continue;
    const i = insights.get(x.id);
    const likes = num(x.like_count), comments = num(x.comments_count);
    const reach = i?.reach ?? null, saves = i?.saved ?? null, shares = i?.shares ?? null;
    posts.push({
      id: x.id, kind: said(x.media_product_type, 20).toLowerCase() || said(x.media_type, 20).toLowerCase(), at: said(x.timestamp, 30), caption: said(x.caption, 300), link: permalink(x.permalink),
      likes, comments, reach, views: i?.views ?? null, saves, shares,
      engagement_rate: reach === null ? null : pct(likes + comments + (saves ?? 0) + (shares ?? 0), reach),
    });
  }
  posts.sort((a, b) => b.at.localeCompare(a.at));
  const rates = posts.map((p) => p.engagement_rate).filter((n): n is number => n !== null);
  return {
    posts,
    totals: {
      posts: posts.length, likes: posts.reduce((n, p) => n + p.likes, 0), comments: posts.reduce((n, p) => n + p.comments, 0), reach: posts.reduce((n, p) => n + (p.reach ?? 0), 0),
      average_engagement_rate: rates.length ? Math.round((rates.reduce((a, b) => a + b, 0) / rates.length) * 100) / 100 : null,
    },
  };
}

export interface IgComment { id: string; post: string; from: string; at: string; text: string; likes: number; answered: boolean }

/**
 * Comments on the account's own posts since `sinceMs`, newest first. A comment counts as answered when the account
 * itself replied under it. The account's own comments are left out. Text and handles are untrusted.
 */
export function readIgComments(byPost: readonly { post: string; raw: readonly unknown[] }[], own: string, sinceMs: number, unansweredOnly: boolean): { comments: IgComment[]; totals: { comments: number; unanswered: number; posts_read: number }; truncated: boolean } {
  const all: IgComment[] = [];
  for (const { post, raw } of byPost) {
    for (const r of raw) {
      const x = obj(r);
      if (!igIdOk(x.id)) continue;
      const at = said(x.timestamp, 30);
      const t = Date.parse(at);
      if (!Number.isFinite(t) || t < sinceMs) continue;
      const from = handle(x.username);
      if (from && from.toLowerCase() === own.toLowerCase()) continue;
      const answered = arr(obj(x.replies).data).some((y) => handle(obj(y).username).toLowerCase() === own.toLowerCase());
      all.push({ id: x.id, post, from, at, text: said(x.text), likes: num(x.like_count), answered });
    }
  }
  all.sort((a, b) => b.at.localeCompare(a.at));
  const unanswered = all.filter((c) => !c.answered).length;
  const shown = (unansweredOnly ? all.filter((c) => !c.answered) : all);
  return { comments: shown.slice(0, MAX_COMMENTS), totals: { comments: all.length, unanswered, posts_read: byPost.length }, truncated: shown.length > MAX_COMMENTS };
}

export interface IgMessage { from: "them" | "us"; at: string; text: string }
export interface IgConversation { id: string; with: string; last_at: string; waiting_on_us: boolean; hours_left_to_reply: number | null; messages: IgMessage[] }

/** Conversations updated in the last WINDOW_HOURS, as the server lists them. */
export function recentConversations(raw: readonly unknown[], now: number): string[] {
  return raw.map(obj).filter((c) => igConvIdOk(c.id) && Date.parse(String(c.updated_time ?? "")) >= now - WINDOW_HOURS * 3_600_000).map((c) => c.id as string).slice(0, MAX_CONVERSATIONS);
}

/**
 * One conversation's recent messages, oldest first. Whether it waits on the business (the person wrote last) and the
 * hours left in Meta's 24-hour window are worked out here. Words are untrusted.
 */
export function readIgConversation(id: string, j: unknown, ownId: string, ownName: string, now: number): IgConversation | null {
  const rows = arr(obj(obj(j).messages).data).map(obj);
  const msgs: (IgMessage & { name: string })[] = [];
  for (const m of rows) {
    const f = obj(m.from);
    const us = String(f.id ?? "") === ownId || handle(f.username).toLowerCase() === ownName.toLowerCase();
    msgs.push({ from: us ? "us" : "them", at: said(m.created_time, 30), text: said(m.message), name: us ? "" : handle(f.username) });
  }
  if (!msgs.length) return null;
  msgs.sort((a, b) => a.at.localeCompare(b.at));
  const last = msgs[msgs.length - 1];
  const lastThem = [...msgs].reverse().find((m) => m.from === "them");
  const left = lastThem ? WINDOW_HOURS - (now - Date.parse(lastThem.at)) / 3_600_000 : null;
  return {
    id, with: msgs.find((m) => m.name)?.name ?? "", last_at: last.at, waiting_on_us: last.from === "them",
    hours_left_to_reply: left === null || !Number.isFinite(left) ? null : Math.max(0, Math.round(left * 10) / 10),
    messages: msgs.slice(-MAX_MESSAGES).map(({ from, at, text }) => ({ from, at, text })),
  };
}

/** Meta's error, short: its message and code. Code 190 is an expired or cancelled sign-in. */
export function igError(j: unknown): { message: string; code: number | null } {
  const e = obj(obj(j).error);
  return { message: said(e.message, 200), code: typeof e.code === "number" ? e.code : null };
}

type Json = Record<string, unknown>;
const obj = (x: unknown): Json => (x && typeof x === "object" && !Array.isArray(x) ? (x as Json) : {});
const arr = (x: unknown): unknown[] => (Array.isArray(x) ? x : []);
const num = (x: unknown): number => (typeof x === "number" && Number.isFinite(x) ? x : Number.isFinite(Number(x)) && x !== null && x !== "" ? Number(x) : 0);
