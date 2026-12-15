// The Inbox's loading screen: drawn like the page (docs/speed.md "Loading screens match their pages"). A link that opens
// a card (?open=) shows only that card on a phone, as the page does.
"use client";
import { useSearchParams } from "next/navigation";
import { InboxSkel } from "@/dashboard/components/pageSkels";

export default function Loading() {
  return <InboxSkel picked={!!useSearchParams().get("open")} />;
}
