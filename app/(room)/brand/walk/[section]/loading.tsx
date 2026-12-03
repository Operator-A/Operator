// The loading frame for the brand book walk (brand book onboarding slice 2), so Keep and continue shows the next section at once.
import { SkelLine } from "@/dashboard/components/skeletons";

export default function Loading() {
  return <div className="dp bw"><div className="bw-top"><SkelLine width="30%" /></div><div className="bw-steps"><SkelLine width="70%" /></div><div className="bw-main"><SkelLine width="40%" /><SkelLine width="60%" /><SkelLine width="50%" /></div></div>;
}
