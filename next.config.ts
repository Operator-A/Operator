import type { NextConfig } from "next";

// Agent jobs behind /api/agents/[agent] (Vercel Schedules or by hand), and the Control Room dashboard.
// The Docker image (Dockerfile, docs/self-host.md) builds with NEXT_OUTPUT=standalone; Vercel builds as usual.
const nextConfig: NextConfig = {
  ...(process.env.NEXT_OUTPUT === "standalone" ? { output: "standalone" as const } : {}),
  // desk files (docs/desk.md, agent desk slice 2): the PDF and spreadsheet readers load as plain Node packages, not bundled;
  // so does the browser driver (docs/browser.md), which only talks to a hosted browser over the DevTools protocol
  serverExternalPackages: ["unpdf", "read-excel-file", "playwright-core"],
  // playwright-core reads its browsers.json at load time through a built path, which the file trace can't see; without
  // it Vercel's functions fail with "Cannot find module .../playwright-core/browsers.json" (check:browser)
  outputFileTracingIncludes: { "/**": ["./node_modules/playwright-core/browsers.json"] },
  // an uploaded export may be up to 1 MB (core/export-rules.ts EXPORT_LIMITS), plus the form around it
  experimental: {
    serverActions: { bodySizeLimit: "2mb" },
    // card 301 (docs/speed.md): a page seen in the last 30 s comes back from the browser at once, and so does
    // one an IntentLink loaded on hover. Every save still shows fresh data: an action's revalidatePath, and
    // the live-run refresher, clear this cache. check:speed keeps both between 1 and 60 s.
    staleTimes: { dynamic: 30, static: 30 },
  },
  // OPERATOR's own MCP server (docs/operator-mcp.md): where Claude finds the sign-in, at the addresses
  // RFC 9728 and RFC 8414 name, answered by plain route handlers.
  // the brand book moved into the Handbook (handbook slice 1, decided 2026-12-07): old links keep working for 30 days
  // (remove after 2027-01-06; check:handbook says when)
  async redirects() {
    return [
      { source: "/brand", destination: "/handbook/chapter/voice", permanent: false },
      { source: "/brand/:path*", destination: "/handbook/:path*", permanent: false },
      { source: "/settings/schedule", destination: "/settings", permanent: false },
      // the Team page left the menu (simpler menu, decided 2026-12-22): teammates are on Jobs, each one's page under it
      // (remove after 2027-01-21; check:nav says when)
      { source: "/team", destination: "/jobs", permanent: false },
      { source: "/team/:id", destination: "/jobs/teammates/:id", permanent: false },
      // Skills left the app (simpler menu slice 2, decided 2026-12-22): old links land on Jobs. Remove after 2027-01-21.
      { source: "/skills", destination: "/jobs", permanent: false },
      { source: "/skills/:path*", destination: "/jobs", permanent: false },
    ];
  },
  async rewrites() {
    return [
      { source: "/.well-known/oauth-protected-resource", destination: "/api/oauth/meta/resource" },
      { source: "/.well-known/oauth-protected-resource/:path*", destination: "/api/oauth/meta/resource" },
      { source: "/.well-known/oauth-authorization-server", destination: "/api/oauth/meta/server" },
      { source: "/.well-known/oauth-authorization-server/:path*", destination: "/api/oauth/meta/server" },
    ];
  },
};

export default nextConfig;
