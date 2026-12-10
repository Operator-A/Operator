// The loading frame for Skills (skills library slice 1), so opening it from the menu shows at once.
import { SkelLine } from "@/dashboard/components/skeletons";

export default function Loading() {
  return (
    <div className="dp sk">
      <header className="sk-head"><span className="sk-hl"><h1>Skills</h1></span></header>
      <div className="sk-grid">{[0, 1, 2].map((i) => <div key={i} className="sk-tile"><SkelLine width="40%" /><SkelLine width="80%" /><SkelLine width="65%" /></div>)}</div>
    </div>
  );
}
