// TikTok (Instagram and TikTok slice 1, docs/mcp-everywhere.md "TikTok"). Pure, so `npm run check:social` and
// `npm run check:mcp` can test it.
//
// Our own server (integrations/tiktok-server.ts) over TikTok's open API (open.tiktokapis.com), signed in with Login
// Kit on OPERATOR's TikTok developer app (TIKTOK_CLIENT_KEY, TIKTOK_CLIENT_SECRET). One sign-in for agents, reads
// only: the account's profile numbers and its own public videos with their views, likes, comments and shares.
// TikTok's open API offers businesses no way to read or answer comments or messages, so there is none here.
// Video titles are untrusted; every number is counted here. The host is fixed and requests never follow redirects.

export const TT_HOST = "https://open.tiktokapis.com";
export const TT_API = `${TT_HOST}/v2`;
export const TT_TOOLS = ["tiktok_account", "tiktok_videos"] as const;
export type TtTool = (typeof TT_TOOLS)[number];
/** The scopes the read sign-in asks for: profile, its counts, and the list of its own public videos. */
export const TT_READ_SCOPES = ["user.info.basic", "user.info.stats", "video.list"] as const;

/** Login Kit's fixed addresses. TikTok names the app's id client_key, not client_id. */
export const TT_AUTH = {
  authorization_endpoint: "https://www.tiktok.com/v2/auth/authorize/",
  token_endpoint: `${TT_API}/oauth/token/`,
  revocation_endpoint: `${TT_API}/oauth/revoke/`,
} as const;

export function ttAuthorizeUrl(o: { clientKey: string; redirectUri: string; state: string; scopes: readonly string[] }): string {
  const u = new URL(TT_AUTH.authorization_endpoint);
  u.searchParams.set("client_key", o.clientKey);
  u.searchParams.set("response_type", "code");
  u.searchParams.set("scope", o.scopes.join(","));
  u.searchParams.set("redirect_uri", o.redirectUri);
  u.searchParams.set("state", o.state);
  return u.toString();
}

/** The scopes a token reply says were granted (TikTok separates them with commas), or null. */
export function ttGrantedScopes(j: unknown): string[] | null {
  const s = obj(j).scope;
  return typeof s === "string" ? s.split(/[,\s]+/).filter(Boolean) : null;
}

export const MAX_VIDEOS = 20;
export const VIDEO_FIELDS = ["id", "title", "create_time", "share_url", "duration", "view_count", "like_count", "comment_count", "share_count"] as const;
export const USER_FIELDS = ["open_id", "display_name", "follower_count", "following_count", "likes_count", "video_count"] as const;

export const ttPaths = {
  user: () => `/user/info/?fields=${USER_FIELDS.join(",")}`,
  videos: () => `/video/list/?fields=${VIDEO_FIELDS.join(",")}`,
};

export type TtArgs = { tool: "tiktok_account" } | { tool: "tiktok_videos"; limit: number };

export function checkTtArgs(tool: string, raw: unknown): TtArgs | { problem: string } {
  const a = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const allowed: Record<string, string[]> = { tiktok_account: [], tiktok_videos: ["limit"] };
  if (!(tool in allowed)) return { problem: `${tool || "that"} isn't a TikTok read tool` };
  const extra = Object.keys(a).filter((k) => !allowed[tool].includes(k));
  if (extra.length) return { problem: `unknown input: ${extra.join(", ")}` };
  if (tool === "tiktok_account") return { tool };
  const limit = a.limit === undefined ? 10 : Number(a.limit);
  if (!Number.isInteger(limit) || limit < 1 || limit > MAX_VIDEOS) return { problem: `limit is a whole number from 1 to ${MAX_VIDEOS}` };
  return { tool: "tiktok_videos", limit };
}

/** TikTok wraps every reply as { data, error: { code: "ok" | …, message } }. Null when it went fine. */
export function ttError(j: unknown): { code: string; message: string } | null {
  const e = obj(obj(j).error);
  const code = typeof e.code === "string" ? e.code : "";
  if (!code || code === "ok") return null;
  return { code: code.slice(0, 40), message: said(e.message, 200) };
}
/** TikTok's codes for a sign-in it no longer accepts. */
export const TT_SIGNIN_CODES = ["access_token_invalid", "scope_not_authorized", "scope_permission_missed"];

const said = (v: unknown, max: number) => (typeof v === "string" ? v.replace(/[\u0000-\u001f\u007f]+/g, " ").replace(/\s+/g, " ").trim().slice(0, max) : "");

export interface TtAccount { id: string; name: string; followers: number; following: number; likes: number; videos: number }
export function readTtAccount(j: unknown): TtAccount | null {
  const u = obj(obj(obj(j).data).user);
  const id = typeof u.open_id === "string" ? u.open_id.slice(0, 100) : "";
  if (!id) return null;
  return { id, name: said(u.display_name, 80), followers: num(u.follower_count), following: num(u.following_count), likes: num(u.likes_count), videos: num(u.video_count) };
}

export interface TtVideo { id: string; at: string; title: string; link: string | null; seconds: number; views: number; likes: number; comments: number; shares: number; engagement_rate: number | null }

/** TikTok's own share link for a video, only on tiktok.com, else null. */
const shareLink = (v: unknown): string | null => {
  if (typeof v !== "string") return null;
  try { const u = new URL(v); return u.protocol === "https:" && (u.hostname === "www.tiktok.com" || u.hostname.endsWith(".tiktok.com")) ? `https://${u.hostname}${u.pathname}`.slice(0, 160) : null; } catch { return null; }
};

/** One page of the video list, and TikTok's cursor for the next. */
export function readTtVideoPage(j: unknown): { rows: unknown[]; cursor: number | null; more: boolean } {
  const d = obj(obj(j).data);
  return { rows: arr(d.videos), cursor: typeof d.cursor === "number" ? d.cursor : null, more: d.has_more === true };
}

/** Videos newest first, with engagement rate (likes + comments + shares) / views in percent, and totals, all here. */
export function readTtVideos(raw: readonly unknown[], limit: number) {
  const videos: TtVideo[] = [];
  for (const r of raw) {
    const x = obj(r);
    const id = typeof x.id === "string" && /^\d{1,30}$/.test(x.id) ? x.id : "";
    if (!id) continue;
    const created = num(x.create_time);
    const views = num(x.view_count), likes = num(x.like_count), comments = num(x.comment_count), shares = num(x.share_count);
    videos.push({ id, at: created ? new Date(created * 1000).toISOString() : "", title: said(x.title, 200), link: shareLink(x.share_url), seconds: num(x.duration), views, likes, comments, shares, engagement_rate: pct(likes + comments + shares, views) });
  }
  videos.sort((a, b) => b.at.localeCompare(a.at));
  const shown = videos.slice(0, limit);
  const views = shown.reduce((n, v) => n + v.views, 0);
  return {
    videos: shown,
    totals: { videos: shown.length, views, likes: shown.reduce((n, v) => n + v.likes, 0), comments: shown.reduce((n, v) => n + v.comments, 0), shares: shown.reduce((n, v) => n + v.shares, 0), average_views: shown.length ? Math.round(views / shown.length) : 0 },
  };
}

const pct = (a: number, b: number) => (b > 0 ? Math.round((a / b) * 10_000) / 100 : null);
type Json = Record<string, unknown>;
const obj = (x: unknown): Json => (x && typeof x === "object" && !Array.isArray(x) ? (x as Json) : {});
const arr = (x: unknown): unknown[] => (Array.isArray(x) ? x : []);
const num = (x: unknown): number => (typeof x === "number" && Number.isFinite(x) ? x : 0);
