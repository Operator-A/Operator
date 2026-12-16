// Traces on the Node.js runtime (instrumentation.ts loads this file only there; see that file).
import { registerOTel } from "@vercel/otel";
import type { ReadableSpan, SpanProcessor } from "@opentelemetry/sdk-trace-base";
import { cleanExported } from "@/core/trace-rules";
import { reportOptions } from "@/core/error-report-rules";

const scrub: SpanProcessor = {
  onStart() {},
  onEnd(span: ReadableSpan) {
    const a = span.attributes as Record<string, unknown>;
    const clean = cleanExported(a);
    for (const k of Object.keys(a)) delete a[k];
    Object.assign(a, clean);
  },
  forceFlush: () => Promise.resolve(),
  shutdown: () => Promise.resolve(),
};

// scrub first, so the exporter after it only ever sees clean spans
registerOTel({ serviceName: "operator", spanProcessors: [scrub, "auto"] });

// Error reports (docs/errors.md): only when the error tracker's address is set. Errors only, cleaned by
// core/error-report-rules.ts; every console.error is reported too (that is how OPERATOR logs a failure it caught).
// Sentry keeps out of OpenTelemetry, so the traces above stay ours.
const dsn = process.env.NEXT_PUBLIC_SENTRY_DSN;
if (dsn) {
  void import("@sentry/nextjs").then((Sentry) => {
    Sentry.init({ ...reportOptions(dsn), enableOpenTelemetrySetup: false, enableRuntimeChannelInjection: false, integrations: [Sentry.captureConsoleIntegration({ levels: ["error"] })] });
  });
}
