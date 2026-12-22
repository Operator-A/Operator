import "server-only";
// Reading one community catalog file (docs/job-maps.md): GET only, no redirects, a size cap, five seconds. Community jobs
// read their index and files this way (core/jobs-catalog.ts). OPERATOR never writes to GitHub.

/** One catalog file's text, refused over `cap` bytes. Throws on any failure. */
export async function catalogText(url: string, cap: number): Promise<string> {
  const res = await fetch(url, { method: "GET", redirect: "error", cache: "no-store", signal: AbortSignal.timeout(5000) });
  if (!res.ok) throw new Error(`${res.status}`);
  if (Number(res.headers.get("content-length") ?? 0) > cap) throw new Error("too big");
  const body = await res.text();
  if (new TextEncoder().encode(body).length > cap) throw new Error("too big");
  return body;
}
