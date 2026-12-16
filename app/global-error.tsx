"use client";
// The page that shows when the whole app fails (it replaces the root layout), and reports the error (docs/errors.md).
import * as Sentry from "@sentry/nextjs";
import { useEffect } from "react";
import "./globals.css";

export default function GlobalError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  useEffect(() => { if (process.env.NEXT_PUBLIC_SENTRY_DSN) Sentry.captureException(error); }, [error]);
  return (
    <html lang="en">
      <body>
        <main style={{ display: "grid", placeItems: "center", padding: "96px 24px", textAlign: "center" }}>
          <div style={{ maxWidth: 360 }}>
            <h1 style={{ fontSize: 20, margin: "0 0 8px" }}>Something went wrong</h1>
            <p style={{ margin: "0 0 16px", opacity: 0.7 }}>OPERATOR hit an error loading this page. Nothing was sent or changed.</p>
            <button type="button" onClick={reset} style={{ font: "inherit", padding: "10px 18px", borderRadius: 999, border: "1px solid currentColor", background: "transparent", cursor: "pointer" }}>Try again</button>
          </div>
        </main>
      </body>
    </html>
  );
}
