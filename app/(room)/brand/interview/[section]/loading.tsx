// The loading frame for the brand interview (brand book slice 3), so opening it from the Brand tab shows at once.
import { SkelLine } from "@/dashboard/components/skeletons";

export default function Loading() {
  return <div className="dp bbi"><div className="bbi-head"><SkelLine width="40%" /></div><div className="bbi-chat"><SkelLine width="60%" /><SkelLine width="50%" /><SkelLine width="70%" /></div></div>;
}
