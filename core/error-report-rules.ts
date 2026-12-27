// Error reports (docs/errors.md, decided 2026-12-16): what OPERATOR sends to the error tracker (Sentry) when the app
// crashes or logs an error. Off unless NEXT_PUBLIC_SENTRY_DSN is set. Pure and import-free, so the browser can load it
// and `npm run check:errors` can test it. An error's text is the only thing that leaves, cleaned here first: no sign-in
// value, no email address, no query string, no cookie, header, form body, user or breadcrumb. No traces, no session
// replay, no feedback widget.

const HIDDEN = "[hidden]";

/** Error text as it may leave: sign-in values, email addresses and query strings taken out, cut short. */
export function cleanText(text: string): string {
  return text
    .replace(/(bearer\s+)[A-Za-z0-9._~+/=-]{8,}/gi, `$1${HIDDEN}`)
    .replace(/("(?:access_token|refresh_token|id_token|client_secret|code|code_verifier|token|api_key|apikey|key|secret|password)"\s*:\s*")[^"]*(")/gi, `$1${HIDDEN}$2`)
    .replace(/(\b(?:access_token|refresh_token|id_token|client_secret|code|code_verifier|token|api_key|apikey|key|secret|password)=)[^&\s"]+/gi, `$1${HIDDEN}`)
    .replace(/\b(sk|rk|pk|whsec|shpat|shpss|xox[abp]|ghp|ghs|gho|github_pat|re)_[A-Za-z0-9_-]{8,}/g, HIDDEN)
    .replace(/\bsk-[A-Za-z0-9_-]{16,}/g, HIDDEN)
    .replace(/[^\s@"'<>()]+@[^\s@"'<>()]+\.[a-z]{2,}/gi, "[address]")
    .replace(/(https?:\/\/[^\s?#"'<>]+)[?#][^\s"'<>]*/gi, "$1")
    .slice(0, 1000);
}

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => !!v && typeof v === "object" && !Array.isArray(v);

/** Node's own runtime warnings ("(node:7) ExperimentalWarning: ..."), printed through console.error: not errors. */
const NODE_WARNING = /^\(node:\d+\) [A-Za-z]*Warning: /;
/**
 * Safari skipping a page slide because the page was hidden (phone locked, tab switched). The page still changed; React
 * ignores the same skip in other browsers' words, but not in these.
 */
const HIDDEN_SLIDE = /^(?:InvalidStateError: )?Transition was aborted because of invalid state\. Document hidden$/;
const isNoise = (e: Obj) => {
  const values = isObj(e.exception) && Array.isArray(e.exception.values) ? e.exception.values : [];
  const first = values.find(isObj);
  const text = typeof e.message === "string" ? e.message : first && typeof first.value === "string" ? first.value : "";
  return NODE_WARNING.test(text) || HIDDEN_SLIDE.test(text);
};

/**
 * An event as it may leave (Sentry's beforeSend): everything but the error's own words and where in the code it was.
 * Null (not sent) for Node's own runtime warnings (decided 2026-12-18) and a page slide Safari skipped while hidden (decided 2026-12-24).
 */
export function cleanEvent<E>(event: E): E | null {
  if (!isObj(event)) return event;
  const e = event as Obj;
  if (isNoise(e)) return null;
  delete e.user; delete e.breadcrumbs; delete e.extra; delete e.server_name;
  if (isObj(e.request)) {
    const url = typeof e.request.url === "string" ? cleanText(e.request.url) : undefined;
    e.request = url ? { url, method: e.request.method } : { method: e.request.method };
  }
  if (isObj(e.contexts)) e.contexts = Object.fromEntries(Object.entries(e.contexts).filter(([k]) => ["os", "runtime", "browser", "device", "nextjs", "trace"].includes(k)));
  if (typeof e.message === "string") e.message = cleanText(e.message);
  if (isObj(e.logentry) && typeof e.logentry.message === "string") e.logentry = { message: cleanText(e.logentry.message) };
  if (isObj(e.exception) && Array.isArray(e.exception.values)) {
    for (const v of e.exception.values) {
      if (!isObj(v)) continue;
      if (typeof v.value === "string") v.value = cleanText(v.value);
      // a stack frame keeps where it was, never the values of its variables
      const frames = isObj(v.stacktrace) && Array.isArray(v.stacktrace.frames) ? v.stacktrace.frames : [];
      for (const f of frames) if (isObj(f)) { delete f.vars; if (typeof f.abs_path === "string") f.abs_path = cleanText(f.abs_path); }
    }
  }
  if (isObj(e.tags)) e.tags = Object.fromEntries(Object.entries(e.tags).map(([k, v]) => [k, typeof v === "string" ? cleanText(v) : v]));
  return event;
}

/** The options every Sentry.init shares: errors only, nothing about the person, cleaned before it leaves. */
export function reportOptions(dsn: string) {
  return {
    dsn,
    environment: process.env.NEXT_PUBLIC_VERCEL_ENV || process.env.VERCEL_ENV || process.env.NODE_ENV,
    sendDefaultPii: false,
    tracesSampleRate: 0,
    maxBreadcrumbs: 0,
    beforeSend: cleanEvent,
  } as const;
}
