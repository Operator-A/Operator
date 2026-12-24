# Error tracking

Decided 2026-12-16, after a day of approved Mercury changes refused with no alert. Two parts:

## 1. The Ops check emails repeated refusals

An approved change that the gateway refuses when it applies it is work the owner expects done that never went out.
Three or more refused for the same reason in a day (`OPS_RULES.REFUSED_APPROVED_MIN`) is a **Fix now** row on
Activity, and is emailed like every Fix-now row (once, then at most every 24 hours). Refusals are counted when they
happen (`executed_at`), not only when the card was made. Other refusals stay one Worth-a-look row. See `docs/ops.md`.

## 2. Crashes go to Sentry, when it is set up

Off until `NEXT_PUBLIC_SENTRY_DSN` is set (self-hosted installs send nothing unless they add their own).

- Server: `instrumentation.ts` `onRequestError` reports errors in pages, route handlers, server actions and the proxy;
  `instrumentation.node.ts` starts Sentry and reports every `console.error` (how OPERATOR logs a failure it caught,
  such as an apply after approve or a scheduler step). Sentry stays out of OpenTelemetry (`enableOpenTelemetrySetup:
  false`), so OPERATOR's own traces are unchanged.
- Browser: `instrumentation-client.ts` and `app/global-error.tsx` (the page shown when the whole app fails).
- What leaves (`core/error-report-rules.ts`, `cleanEvent` as `beforeSend`): the error's words and where in the code it
  was. Sign-in values, email addresses, query strings, cookies, headers, form bodies, the user, breadcrumbs and stack
  variables are taken out. No traces, session replay or feedback widget, and no source maps upload.
- What is never sent: Node's own runtime warnings, and Safari's note that it skipped a page slide because the page was
  hidden (phone locked, tab switched; decided 2026-12-24). Neither is a failure.

`npm run check:errors` tests the cleaning and that it stays off without the address.

### Setting it up (owner)

1. Sign up at sentry.io (the free Developer plan is enough).
2. Create a project: platform **Next.js**, name `operator`.
3. Copy its **DSN** (Settings > Projects > operator > Client Keys (DSN)).
4. In Vercel: project > Settings > Environment Variables > add `NEXT_PUBLIC_SENTRY_DSN` with the DSN, for Production
   (and Preview if wanted), then redeploy.
5. In Sentry: Alerts > Create Alert > Issues > "A new issue is created" > send an email to you.
