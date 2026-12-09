import { redirect } from "next/navigation";
import { INBOX_HREF } from "@/dashboard/inbox-rules";

// Everything the Approvals page held now lives in the Inbox (docs/inbox.md, inbox slice 1). Old links and bookmarks land there.
export default function Approvals() {
  redirect(INBOX_HREF);
}
