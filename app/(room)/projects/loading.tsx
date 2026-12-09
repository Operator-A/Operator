// The loading frame for Projects (projects slice 1), so opening it from the menu shows at once.
import { SkelLine } from "@/dashboard/components/skeletons";

export default function Loading() {
  return (
    <div className="dp pj">
      <div className="pj-head"><h1>Projects</h1></div>
      <section className="pj-table">{[0, 1, 2].map((i) => <div key={i} className="pj-tr"><span /><SkelLine width="70%" /></div>)}</section>
    </div>
  );
}
