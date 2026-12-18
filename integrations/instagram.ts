import "server-only";
// Instagram, reads (Instagram and TikTok slice 1, docs/mcp-everywhere.md "Instagram"). Calls our own Instagram server
// through integrations/mcp.ts on the agents' sign-in. There is no write here: replies and posts come later as gateway
// action types on their own sign-ins.
import { callMcpTool } from "./mcp";
import type { IgAccount, IgComment, IgConversation, IgPost } from "@/core/instagram-rules";

export const instagramAccount = async () => (await callMcpTool("instagram", "instagram_account", {})) as { account: IgAccount };

export const instagramPosts = async (limit: number) =>
  (await callMcpTool("instagram", "instagram_posts", { limit })) as { account: string; posts: IgPost[]; totals: { posts: number; likes: number; comments: number; reach: number; average_engagement_rate: number | null } };

export const instagramComments = async (days: number, unanswered: boolean) =>
  (await callMcpTool("instagram", "instagram_comments", { days, unanswered })) as { account: string; days: number; comments: IgComment[]; totals: { comments: number; unanswered: number; posts_read: number }; truncated: boolean };

export const instagramMessages = async () =>
  (await callMcpTool("instagram", "instagram_messages", {})) as { account: string; conversations: IgConversation[]; totals: { conversations: number; waiting_on_us: number } };
