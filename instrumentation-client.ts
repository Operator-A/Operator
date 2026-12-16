// Error reports from the browser (docs/errors.md): only when the error tracker's address is set. Errors only, cleaned
// by core/error-report-rules.ts; no traces, session replay or feedback widget.
import * as Sentry from "@sentry/nextjs";
import { reportOptions } from "@/core/error-report-rules";

const dsn = process.env.NEXT_PUBLIC_SENTRY_DSN;
if (dsn) Sentry.init({ ...reportOptions(dsn), integrations: [] });
