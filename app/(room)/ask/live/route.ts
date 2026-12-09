// One ask as it goes (docs/handoffs.md): the work card polls this while its hand-offs run, and stops when the ask
// ends. Read-only; the Control Room login guards it like every page. Money is worked out in code (core/handoffs.ts).
import { cookies } from "next/headers";
import { SESSION_COOKIE } from "@/dashboard/session";
import { memberFromCookie } from "@/dashboard/data";
import { askById } from "@/core/handoffs";

export async function GET(req: Request) {
  if (!(await memberFromCookie((await cookies()).get(SESSION_COOKIE)?.value))) return Response.json({ error: "Sign in again." }, { status: 401 });
  const id = new URL(req.url).searchParams.get("ask") ?? "";
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)) return Response.json({ error: "Bad request." }, { status: 400 });
  const ask = await askById(id);
  if (!ask) return Response.json({ error: "Not found." }, { status: 404 });
  return Response.json({ ask }, { headers: { "cache-control": "no-store" } });
}
