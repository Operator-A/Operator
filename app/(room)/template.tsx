import { ViewTransition } from "react";
import { BACK_SLIDE } from "@/dashboard/phone-header-rules";

// The back slide (decided 2026-12-14): a template mounts afresh on every navigation, so this wraps each page in one place.
// Only a navigation tagged as going back (the phone header's back arrow) slides: the page leaves to the right and the one
// above comes in from the left. Every other change (links, the browser's own back, a refresh, a loading page) doesn't move.
export default function RoomTemplate({ children }: { children: React.ReactNode }) {
  return (
    <ViewTransition enter={{ [BACK_SLIDE]: BACK_SLIDE, default: "none" }} exit={{ [BACK_SLIDE]: BACK_SLIDE, default: "none" }} default="none">
      {children}
    </ViewTransition>
  );
}
