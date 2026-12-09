import { redirect } from "next/navigation";
import { INBOX_HREF } from "@/dashboard/inbox-rules";

// The proposals list now lives in the Inbox (docs/inbox.md, inbox slice 1): pending ones as Approve cards, decided ones
// under History and levels. Each proposal keeps its own page, /proposals/[id].
export default function Proposals() {
  redirect(INBOX_HREF);
}
