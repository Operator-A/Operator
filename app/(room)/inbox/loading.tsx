// The loading frame for the Inbox (inbox slice 1), so opening it from the menu or the bell shows at once.
import { SkelLine } from "@/dashboard/components/skeletons";

export default function Loading() {
  return (
    <div className="dp ibx">
      <div className="ibx-head"><h1>Inbox</h1></div>
      <div className="ibx-grid">
        <section className="ibx-list">{[0, 1, 2].map((i) => <div key={i} className="ibx-row"><SkelLine width="70%" /></div>)}</section>
        <section className="ibx-open"><SkelLine width="40%" /><SkelLine width="80%" /><SkelLine width="60%" /></section>
      </div>
    </div>
  );
}
