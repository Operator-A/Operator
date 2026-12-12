import { redirect } from "next/navigation";
import { settingUp } from "@/core/setup";
import Jobs from "./jobs/page";

// Home is Jobs (docs/job-maps.md, slice 2 part 3, decided 2026-12-12): every job, the step it's on and what's waiting on
// you. A business still setting up goes to /start first. It replaces the Company page (Today), which is deleted.
// every Control Room page has the same limit, so a click lands on a warm function (layout.tsx)
export const maxDuration = 300;

export default async function Home() {
  if (await settingUp()) redirect("/start");
  return <Jobs />;
}
