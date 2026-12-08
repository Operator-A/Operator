// Downloads one file on an agent's desk (docs/desk.md, agent desk slice 2): any signed-in member of the business
// gets a two-minute signed link to the private file, named as it is on the desk. Read-only.
import { cookies } from "next/headers";
import { SESSION_COOKIE } from "@/dashboard/session";
import { memberFromCookie } from "@/dashboard/data";
import { deskFileLink } from "@/core/desk";
import { withOrg } from "@/core/tenancy";

export async function GET(_req: Request, ctx: { params: Promise<{ id: string; file: string }> }) {
  const me = await memberFromCookie((await cookies()).get(SESSION_COOKIE)?.value);
  if (!me) return new Response("Sign in again.", { status: 401 });
  const { id, file } = await ctx.params;
  if (!/^[a-z0-9_]{1,60}$/.test(id)) return new Response("Not found.", { status: 404 });
  const url = await withOrg(me.orgId, () => deskFileLink(id, file)).catch(() => null);
  if (!url) return new Response("That file is gone.", { status: 404 });
  return Response.redirect(url, 302);
}
