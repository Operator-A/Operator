// Card 440: a button on a server-drawn card that asks Avery something. Her chat is her Ask page (pages instead of
// drawers slice 3), so the button opens it with the words typed in (?say=…); the owner reads them and sends.
import Link from "next/link";
import { companyAskHref } from "@/dashboard/company-rules";

export function AskAveryButton({ say, className, children }: { say: string; className?: string; children: React.ReactNode }) {
  return <Link href={companyAskHref("overview", say)} className={className}>{children}</Link>;
}
