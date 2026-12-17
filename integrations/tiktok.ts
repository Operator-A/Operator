import "server-only";
// TikTok, reads (Instagram and TikTok slice 1, docs/mcp-everywhere.md "TikTok"). Calls our own TikTok server through
// integrations/mcp.ts on the agents' sign-in. There is no write here.
import { callMcpTool } from "./mcp";
import type { TtAccount, TtVideo } from "@/core/tiktok-rules";

export const tiktokAccount = async () => (await callMcpTool("tiktok", "tiktok_account", {})) as { account: TtAccount };

export const tiktokVideos = async (limit: number) =>
  (await callMcpTool("tiktok", "tiktok_videos", { limit })) as { videos: TtVideo[]; totals: { videos: number; views: number; likes: number; comments: number; shares: number; average_views: number } };
