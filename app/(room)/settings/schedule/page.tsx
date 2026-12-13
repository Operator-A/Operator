// Settings > Schedule (docs/org-schedule.md): the org switch. Jobs only start on their own while the business is on
// (docs/job-maps.md); the agents' day and the chains that were here went with the clean slate (jobs slice 2 part 3).
import { turnOffOrg, turnOrgBackOn } from "@/dashboard/actions";
import { OrgSwitch } from "@/dashboard/components/OrgSwitch";
import { getOrgSwitch, getTz } from "@/dashboard/data";
import { controlsOn } from "@/dashboard/session";
import { SectionHead } from "@/dashboard/components/settingsHead";

export const maxDuration = 300;

export default async function SchedulePage() {
  const [tz, org] = await Promise.all([getTz(), getOrgSwitch()]);
  return (
    <>
      <SectionHead title="Schedule" sub="Whether your jobs start on their own." />
      <OrgSwitch tz={tz} org={org} controls={controlsOn()} turnOn={turnOrgBackOn} turnOff={turnOffOrg} />
    </>
  );
}
