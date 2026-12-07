// The loading frame for a brand book section (brand book slice 2), so opening one from the Brand tab shows at once.
import { SkelLine } from "@/dashboard/components/skeletons";

export default function Loading() {
  return <div className="dp bbp"><div className="bb-panel"><SkelLine width="30%" /><SkelLine width="60%" /><SkelLine width="80%" /></div></div>;
}
