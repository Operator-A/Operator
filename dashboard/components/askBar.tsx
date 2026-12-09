"use client";
// The Ask your team bar (docs/handoffs.md, slice 3), as in the approved mockup: one line under the top of every page on
// a wide screen, and on a phone a dark Ask pill at the bottom right (decided 2026-12-09, moved out of the header) that
// opens the Ask page with the keyboard up. The bar
// opens the chief of staff's Ask page with the words sent once (?say=…&send=1); the chief answers or hands it out. It
// adds no fetch to a page load, and it hides on the Ask pages, where the chat box is the same thing.
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useState } from "react";
import { askBarHref, showAskBar } from "@/dashboard/ask-page-rules";

const BUBBLE = <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" aria-hidden="true"><path d="M21 12a8 8 0 0 1-11.6 7.1L4 20l1-4.6A8 8 0 1 1 21 12z" /></svg>;

export function AskBar({ chief }: { chief: string }) {
  const path = usePathname();
  const router = useRouter();
  const [text, setText] = useState("");
  if (!showAskBar(path)) return null;
  return (
    <form className="askbar" aria-label="Ask your team" onSubmit={(e) => { e.preventDefault(); if (text.trim()) router.push(askBarHref(text)); }}>
      <span className="askbar-ic">{BUBBLE}</span>
      <label htmlFor="askbar" className="sr-only">Ask your team</label>
      <input id="askbar" value={text} maxLength={1000} onChange={(e) => setText(e.target.value)} placeholder={`Ask your team anything. ${chief} answers or hands it out.`} />
      <button type="submit" disabled={!text.trim()}>Ask</button>
    </form>
  );
}

/**
 * The phone's Ask pill, bottom right (decided 2026-12-09): the one way to ask on a phone. A department page draws its
 * own pill that asks its head (`ask-fab-dept`), and this one steps aside there (CSS); above a page's own bottom bar it
 * sits higher (`.ask-fab` in globals.css, check:phone-ask).
 */
export function AskFab({ chief }: { chief: string }) {
  const path = usePathname();
  if (!showAskBar(path)) return null;
  return <Link href={askBarHref("", true)} className="ask-fab ask-fab-team" aria-label={`Ask your team (${chief})`}>{BUBBLE}<span>Ask</span></Link>;
}
