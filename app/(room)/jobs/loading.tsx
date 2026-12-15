// The /jobs link goes to the Overview's list (decided 2026-12-15): its loading screen is that list.
import { OverviewSkel } from "@/dashboard/components/pageSkels";

export default function Loading() {
  return <OverviewSkel view="list" />;
}
