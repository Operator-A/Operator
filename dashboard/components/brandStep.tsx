"use client";
// Setup's Brand book step (docs/setup.md, brand book onboarding slice 1, decided 2026-12-03), ported from the approved
// mockup's "Brand book: intro and pick how": why it matters and how long it takes (worked out in code), two ways to
// build it, Start and Skip for now. Do it here is free while setup is open and, with no Claude yet, waits on the Claude
// choice (slice 2). The pick stays in the browser; Start and Skip each call one server action that returns where to go
// (never a second render from the browser, docs/speed.md).
import { useState, useTransition, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import type { ActionResult } from "@/dashboard/actions";
import type { BrandWay } from "@/core/brand-onboarding-rules";
import { Toast } from "./client";

type Go = ActionResult & { href?: string };

export function BrandStep({ name, seat, minutes, talks, firstTitle, owner, claude, start, skip }: {
  name: string; seat: string | null; minutes: number; talks: { n: number; min: number; max: number }; firstTitle: string | null; owner: boolean;
  /** The Claude choice (slice 2), when the business has no Claude yet: Do it here waits on it. */
  claude: ReactNode;
  start: (way: BrandWay) => Promise<Go>; skip: () => Promise<Go>;
}) {
  const [way, setWay] = useState<BrandWay>("here");
  const [t, setT] = useState<ActionResult | null>(null);
  const [busy, run] = useTransition();
  const router = useRouter();
  const go = (act: () => Promise<Go>) => run(async () => {
    let r: Go;
    try { r = await act(); } catch (e) { r = { ok: false, text: e instanceof Error ? e.message : "Something went wrong." }; }
    if (!r.ok) { setT(r); return; }
    if (r.href?.startsWith("/") && !r.href.startsWith("//")) router.push(r.href);
  });
  return (
    <section className="bs wg-enter">
      <div className="bs-head">
        <div className="wg-eyebrow">Last step · about {minutes} minutes</div>
        <h1 className="ob-h1">Now tell your agents who {name} is.</h1>
        <p className="ob-lede">Your brand book is what every agent reads before it writes anything: why you exist, who you serve, your story in a line, how you sound and what you talk about. With it, a product description or an email draft sounds like you and speaks to your customers. Without it, agents guess.</p>
      </div>
      <div className="bs-facts">
        <span>{talks.n} short talks, {talks.min} to {talks.max} minutes each</span>
        <span>Plus a minute for colors and fonts</span>
        <span>Stop after any one: what you keep is saved</span>
      </div>
      <div className="bs-ways">
        <button type="button" className={`bs-way${way === "here" ? " on" : ""}`} aria-pressed={way === "here"} onClick={() => setWay("here")} disabled={busy}>
          <span className="bs-way-h"><b>Do it here</b><span className="ob-chip">Free during setup</span></span>
          <span className="bs-way-p">{seat ?? "Your chief of staff"} interviews you on OPERATOR, one question at a time, asks for a real example when an answer is vague, and drafts each section for you to keep.</span>
        </button>
        <button type="button" className={`bs-way${way === "own" ? " on" : ""}`} aria-pressed={way === "own"} onClick={() => setWay("own")} disabled={busy}>
          <span className="bs-way-h"><b>Use your own AI</b><span className="ob-chip soon">ChatGPT, Claude or any chat</span></span>
          <span className="bs-way-p">For each section you copy a prompt into your AI. It interviews you, then you bring its answer back here to keep.</span>
        </button>
      </div>
      {way === "here" && claude && <div className="bs-claude"><b>First, how your agents think.</b> {seat ?? "Your chief of staff"} needs Claude to interview you.{claude}</div>}
      <div className="bs-go">
        {owner
          ? <button type="button" className="ob-btn wide" disabled={busy || (way === "here" && !!claude)} onClick={() => go(() => start(way))}>{busy ? "Opening…" : firstTitle ? `Start with ${firstTitle}` : "Open your brand book"}</button>
          : <span className="ob-sub">An owner of this business keeps each section. You can still start it from Company › Brand.</span>}
        <button type="button" className="ob-link" disabled={busy} onClick={() => go(skip)}>Skip for now. It waits on your Company page.</button>
      </div>
      <Toast t={t} onDone={() => setT(null)} />
    </section>
  );
}
