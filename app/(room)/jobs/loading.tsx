// The /jobs link goes to the Overview's Feed (decided 2026-12-21): its loading screen is that feed.
import { OverviewSkel } from "@/dashboard/components/pageSkels";

export default function Loading() {
  return <OverviewSkel view="feed" />;
}
