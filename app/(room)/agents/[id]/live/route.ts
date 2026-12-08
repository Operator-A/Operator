// The live card's numbers (docs/desk.md, "Long runs"; agent desk slice 3): the agent's long run going now, its steps,
// spend and time against their limits and its last few steps, or null once it ended. One run row and its steps, for any
// signed-in member of the business. Read-only; Stop is the owner's server action.
import { cookies } from "next/headers";
import { SESSION_COOKIE } from "@/dashboard/session";
import { memberFromCookie } from "@/dashboard/data";
import { liveLong } from "@/core/long-run";
import { withOrg } from "@/core/tenancy";

export async function GET(_req: Request, ctx: { params: Promise<{ id: string }> }) {
  const me = await memberFromCookie((await cookies()).get(SESSION_COOKIE)?.value);
  if (!me) return Response.json({ error: "Sign in again." }, { status: 401 });
  const { id } = await ctx.params;
  if (!/^[a-z0-9_]{1,60}$/.test(id)) return Response.json({ error: "Not found." }, { status: 404 });
  const live = await withOrg(me.orgId, () => liveLong(id)).catch(() => null);
  return Response.json({ live }, { headers: { "cache-control": "no-store" } });
}
