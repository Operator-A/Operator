// The loading frame for Jobs (docs/job-maps.md, slice 1), so opening it shows at once.
import { SkelLine } from "@/dashboard/components/skeletons";

export default function Loading() {
  return (
    <div className="dp jb">
      <div className="jb-head"><div className="jb-title"><h1>Jobs</h1></div></div>
      <section className="jb-list">{[0, 1, 2].map((i) => <div key={i} className="jb-glass jb-job"><SkelLine width="70%" /></div>)}</section>
    </div>
  );
}
