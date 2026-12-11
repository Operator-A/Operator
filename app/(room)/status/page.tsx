import { redirect } from "next/navigation";
import { ACTIVITY_HREF } from "@/dashboard/activity-rules";

// Status is the Ops check at the top of Activity now (docs/ops.md): old alert emails land on it.
export default function Status() {
  redirect(`${ACTIVITY_HREF}#ops`);
}
