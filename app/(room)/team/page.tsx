import { requireSession } from "@/dashboard/data";
import { teamView } from "@/core/teammates";
import { TeamHome } from "@/dashboard/components/team";
import { atLeast } from "@/core/roles";

// Team (docs/job-maps.md, jobs slice 3b): steps ready to become teammates, the teammates, and steps on their way. One read
// round after the session.
export default async function Team() {
  const [me, v] = await Promise.all([requireSession(), teamView()]);
  return <TeamHome v={"missing" in v ? null : v} missing={"missing" in v ? v.missing : undefined} owner={atLeast(me.role, "owner")} />;
}
