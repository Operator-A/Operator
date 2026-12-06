// Back from an MCP server's sign-in page (docs/company-mode.md, slice 6): checks the state against
// the sealed cookie, trades the code for a token, keeps it encrypted, and returns to Connections.
import { NextResponse, type NextRequest } from "next/server";
import { revalidatePath } from "next/cache";
import { SESSION_COOKIE } from "@/dashboard/session";
import { memberFromCookie } from "@/dashboard/data";
import { atLeast } from "@/core/roles";
import { isMcpId } from "@/core/mcp-rules";
import { isCustomId } from "@/core/custom-mcp-rules";
import { PENDING_COOKIE, finishConnect } from "@/integrations/mcp";
import { audit } from "@/core/audit";
import { BACK_COOKIE, backTarget } from "@/core/tools-step-rules";

export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const me = await memberFromCookie(req.cookies.get(SESSION_COOKIE)?.value);
  if (!me) return NextResponse.redirect(new URL("/login", req.url));
  if (!atLeast(me.role, "owner")) return NextResponse.redirect(new URL("/connections", req.url));
  if (!isMcpId(id) && !isCustomId(id)) return NextResponse.redirect(new URL("/connections", req.url));
  const fromStart = req.cookies.get(BACK_COOKIE)?.value === "start" && !isCustomId(id);
  const back = new URL(fromStart ? backTarget("start", id) : isCustomId(id) ? `/connections/${id}` : `/connections?c=${encodeURIComponent(id)}`, req.url);
  if (fromStart) back.searchParams.set("c", id);
  const q = req.nextUrl.searchParams;
  try {
    const r = await finishConnect(id, req.cookies.get(PENDING_COOKIE)?.value, { code: q.get("code"), state: q.get("state"), error: q.get("error"), realmId: q.get("realmId") });
    // GitHub with no install yet: on to GitHub's install page (an address made in code), then back through Connect
    if (r?.next) {
      const res = NextResponse.redirect(r.next);
      res.cookies.set(PENDING_COOKIE, "", { httpOnly: true, secure: true, sameSite: "lax", path: `/connections/${id}`, maxAge: 0 });
      return res;
    }
    await audit(me, "connect", id);
    back.searchParams.set("connected", "1");
    revalidatePath("/", "layout");
  } catch (e) {
    back.searchParams.set("problem", `Not connected: ${(e instanceof Error ? e.message : String(e)).slice(0, 200)}`);
  }
  const res = NextResponse.redirect(back);
  res.cookies.set(PENDING_COOKIE, "", { httpOnly: true, secure: true, sameSite: "lax", path: `/connections/${id}`, maxAge: 0 });
  res.cookies.set(BACK_COOKIE, "", { httpOnly: true, secure: true, sameSite: "lax", path: `/connections/${id}`, maxAge: 0 });
  return res;
}
