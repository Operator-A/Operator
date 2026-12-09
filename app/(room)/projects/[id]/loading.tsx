// The loading frame for a project (projects slice 1).
import { SkelLine } from "@/dashboard/components/skeletons";

export default function Loading() {
  return (
    <div className="dp pj pj-one">
      <section className="pj-top"><SkelLine width="40%" /><SkelLine width="70%" /></section>
      <div className="pj-board">{[0, 1, 2, 3].map((i) => <section key={i} className="pj-col"><SkelLine width="50%" /><SkelLine width="80%" /></section>)}</div>
    </div>
  );
}
