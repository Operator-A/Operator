import { NextResponse, type NextRequest } from "next/server";
import { SESSION_COOKIE, validSessionToken } from "@/dashboard/session";

// Guards the Control Room pages. /api/* keeps its own bearer check and is not touched here.
// /.well-known/ is open: it says where Claude signs in (docs/operator-mcp.md), and holds nothing private.
// /signup is open: it is not found unless the cloud edition fills the slot (core/extensions.ts).
// /shopify/ is open: Shopify's install opens it before anyone is signed in, and its page inside Shopify admin is a
// third-party frame with no OPERATOR cookie. Each route checks the signature, the sign-in and the role itself.
export function proxy(req: NextRequest) {
  if (validSessionToken(req.cookies.get(SESSION_COOKIE)?.value)) return NextResponse.next();
  const url = new URL("/login", req.url);
  if (req.nextUrl.pathname !== "/") url.searchParams.set("next", req.nextUrl.pathname + req.nextUrl.search);
  return NextResponse.redirect(url);
}

export const config = {
  matcher: ["/((?!api/|\\.well-known/|login|signup|auth/|shopify/|_next/static|_next/image|favicon.ico|icon.svg).*)"],
};
