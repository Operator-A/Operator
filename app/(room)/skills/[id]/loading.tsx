// A skill's loading screen, or New skill's: drawn like the page (docs/speed.md "Loading screens match their pages").
"use client";
import { usePathname } from "next/navigation";
import { SkillSkel } from "@/dashboard/components/pageSkels";

export default function Loading() {
  return <SkillSkel isNew={usePathname().endsWith("/skills/new")} />;
}
