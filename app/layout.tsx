import type { Metadata } from "next";
import localFont from "next/font/local";
import { cookies } from "next/headers";
import { Analytics } from "@vercel/analytics/next";
import "./globals.css";

// Plus Jakarta Sans (SIL OFL, app/fonts/OFL.txt), kept in the repo so a build never downloads it: the Google Fonts download at build time started
// failing the build step (decided 2026-12-17).
const sans = localFont({ src: "./fonts/plus-jakarta-sans-latin.woff2", weight: "200 800", display: "swap", variable: "--font-sans" });

export const metadata: Metadata = { title: "Control Room · OPERATOR", description: "Mission control for a business’s agents", robots: { index: false, follow: false } };

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const theme = (await cookies()).get("cr_theme")?.value === "dark" ? "dark" : "light";
  return (
    <html lang="en" data-theme={theme} className={sans.variable}>
      <body>
        {children}
        <Analytics />
      </body>
    </html>
  );
}
