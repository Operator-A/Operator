// The loading frame for a Handbook chapter (handbook slice 1), so opening it from the menu shows at once.
import { SkelLine } from "@/dashboard/components/skeletons";

export default function Loading() {
  return <div className="dp hb"><div className="hb-panel"><SkelLine width="30%" /><SkelLine width="60%" /><SkelLine width="80%" /></div></div>;
}
