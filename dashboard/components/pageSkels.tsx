// Each page's loading screen (decided 2026-12-15, docs/speed.md "Loading screens match their pages"): the page's own
// outer frame, with its wrapper classes, its fixed title and the layout of its cards, and grey bars where its words come
// from data. A loading screen reads nothing and calls nothing: it is the line Next.js pre-loads a page up to, so a tap
// shows it at once. check:skeletons keeps each one matched to its page (dashboard/skeleton-rules.ts).
import type { CSSProperties } from "react";

/** A grey placeholder bar or block. */
export function Sk({ w = "100%", h = 14, r = 7, style }: { w?: number | string; h?: number; r?: number; style?: CSSProperties }) {
  return <span className="skel" aria-hidden="true" style={{ display: "block", width: w, height: h, borderRadius: r, flex: "none", ...style }} />;
}

/** The jobs pages' header: an optional breadcrumb, the title (fixed words, or a bar) and its line under it. */
function JbHead({ crumb, title, sub = ["70%"], actions }: { crumb?: boolean; title: string | null; sub?: string[]; actions?: number[] }) {
  return (
    <>
      {crumb && <nav className="jb-crumb" aria-hidden="true"><Sk w={150} h={12} /></nav>}
      <div className="jb-head">
        <div className="jb-title">
          {title ? <h1>{title}</h1> : <h1><Sk w="min(380px, 70vw)" h={34} r={10} /></h1>}
          {sub.length > 0 && <div style={{ display: "flex", flexDirection: "column", gap: 8, marginTop: 6 }}>{sub.map((w, i) => <Sk key={i} w={w} />)}</div>}
        </div>
        {actions?.map((w, i) => <Sk key={i} w={w} h={44} r={999} />)}
      </div>
    </>
  );
}

const Status = ({ children, className }: { children: React.ReactNode; className: string }) => (
  <div className={className} role="status" aria-live="polite" aria-label="Loading">{children}</div>
);

/** The Overview (Home): the map of departments' jobs as step squares, or the list of jobs. */
export function OverviewSkel({ view }: { view: "map" | "list" }) {
  // on a phone, New job is a round + at the end of the row (as the page draws it, NewJobPlus)
  const plus = <span className="ov-plus" style={{ background: "none" }}><Sk w={44} h={44} r={999} /></span>;
  const pills = (n: number) => Array.from({ length: n }, (_, i) => <Sk key={i} w={i ? 64 : 56} h={36} r={999} />);
  return (
    <Status className={`dp jb ov-page ${view}`}>
      <div className="jb-head">
        <div className="jb-title"><h1>Overview</h1><div style={{ marginTop: 6 }}><Sk w="min(460px, 80vw)" /></div></div>
        <Sk w={124} h={44} r={999} />
        <span className="ov-new"><Sk w={110} h={44} r={999} /></span>
        {view === "list" && plus}
      </div>
      {view === "map" ? (
        <div className="ov">
          <div className="ov-bar">
            <div className="ov-tools">{pills(2)}{plus}</div>
            <div className="ov-legend">{[0, 1, 2, 3].map((i) => <Sk key={i} w={86} h={14} />)}</div>
          </div>
          <div className="ov-split">
            <div className="ov-grid">
              {[3, 2].map((jobs, d) => (
                <section key={d} className="jb-glass ov-dept" aria-hidden="true">
                  <div className="ov-dhead"><Sk w={110} h={18} /></div>
                  {Array.from({ length: jobs }, (_, j) => (
                    <div key={j} className="ov-job">
                      <div className="ov-jhead"><Sk w="45%" h={15} /><Sk w={80} h={22} r={999} style={{ marginLeft: "auto" }} /></div>
                      <div className="ov-steps">{Array.from({ length: 4 - (j % 2) }, (_, s) => <div key={s} className="ov-cell"><Sk w={44} h={44} r={12} /><Sk w={56} h={10} /></div>)}</div>
                    </div>
                  ))}
                </section>
              ))}
            </div>
          </div>
        </div>
      ) : (
        <section className="jb-list" aria-hidden="true">
          <div className="jb-row"><b>All jobs</b></div>
          {[0, 1, 2, 3].map((i) => (
            <div key={i} className="jb-glass jb-job">
              <div className="jb-name"><Sk w="80%" h={16} /><Sk w="55%" h={12} style={{ marginTop: 6 }} /></div>
              <div className="jb-grow jb-col"><div className="jb-dots">{[0, 1, 2, 3].map((d) => <i key={d} className="jb-d todo" />)}</div><Sk w="60%" h={12} /></div>
              <Sk w={84} h={24} r={999} />
            </div>
          ))}
        </section>
      )}
    </Status>
  );
}

/** A step row on a job's page or in the editor: its number and a card. */
/** Steps: on a computer a numbered card each; on a phone one grouped list of rows (number, name, who). */
function StepRows({ n, rail = true }: { n: number; rail?: boolean }) {
  return (
    <div className="jb-slist">
      {Array.from({ length: n }, (_, i) => (
        <div key={i} className="jb-step">
          {rail && <div className="jb-rail"><span className="jb-n wait">{i + 1}</span>{i < n - 1 && <span className="jb-line" />}</div>}
          <div className="jb-glass jb-card wait">
            <div className="jb-fhead"><span className="jb-n wait">{i + 1}</span><span className="jb-fmain"><Sk w="62%" h={15} /><Sk w="38%" h={11} /></span></div>
            <div className="jb-fbody"><div style={{ display: "flex", flexDirection: "column", gap: 10 }}><Sk w="50%" h={18} /><Sk w="80%" /><Sk w="40%" /></div></div>
          </div>
        </div>
      ))}
    </div>
  );
}

/** A job's page: breadcrumb, title, Talk / Edit map / Practice run / Run it, its steps, and the side boxes. */
export function JobSkel() {
  return (
    <Status className="dp jb">
      <JbHead crumb title={null} sub={["30%", "60%"]} actions={[180, 104, 116, 88]} />
      <div className="jb-split">
        <section aria-hidden="true" className="jb-steps">
          <div className="jb-shead"><span>Steps</span></div>
          <StepRows n={4} />
        </section>
        <aside className="jb-side" aria-hidden="true">
          {[90, 170, 150].map((h, i) => <div key={i} className="jb-glass jb-box"><Sk w="40%" h={11} /><Sk w="100%" h={h - 50} r={10} /></div>)}
        </aside>
      </div>
    </Status>
  );
}

/** Edit map: breadcrumb, "Edit <job>", the job's name, budget and start, then its steps. */
export function EditSkel() {
  return (
    <Status className="dp jb">
      <JbHead crumb title={null} sub={["75%"]} />
      <section className="jb-glass jb-box jb-form" aria-hidden="true">
        {[0, 1, 2].map((i) => <div key={i} style={{ display: "flex", flexDirection: "column", gap: 8 }}><Sk w={90} h={12} /><Sk h={40} r={12} /></div>)}
      </section>
      <section aria-hidden="true" className="jb-steps"><StepRows n={3} /></section>
    </Status>
  );
}

/** New job: the chat with OPERATOR, either its first screen (a question, chips, the library picks) or a job's map with the
 *  chat beside it (on a phone, the Talk / Map switch over it). */
export function NewJobSkel({ withMap }: { withMap: boolean }) {
  if (withMap) {
    return (
      <Status className="dp jb jc">
        <div className="jc-top" aria-hidden="true">
          <div className="jb-title"><nav className="jb-crumb"><Sk w={120} h={12} /></nav><h1>New job</h1></div>
          <Sk w={100} h={40} r={999} style={{ marginLeft: "auto" }} /><Sk w={104} h={40} r={999} />
        </div>
        <div className="jc-tabs" aria-hidden="true">
          <span className="jc-tabpill" style={{ transform: "translateX(100%)" }} />
          <button type="button" tabIndex={-1}>Talk</button><button type="button" tabIndex={-1} className="on">Map</button>
        </div>
        <section className="jb-glass jb-box" aria-hidden="true" style={{ display: "flex", flexDirection: "column", gap: 12 }}>
          <Sk w={90} h={16} /><Sk h={40} r={12} />
          {[0, 1, 2, 3, 4].map((i) => <Sk key={i} h={50} r={16} />)}
        </section>
      </Status>
    );
  }
  return (
    <Status className="dp jb jc start">
      <div className="jc-sscroll" aria-hidden="true">
        <nav className="jb-crumb"><Sk w={120} h={12} /></nav>
        <div className="jb-head"><div className="jb-title"><h1>New job</h1></div></div>
        <div className="jc-col">
          <section className="jb-glass jc-start">
            <div className="jc-who"><Sk w={34} h={34} r={999} /><Sk h={58} r={16} style={{ flex: 1 }} /></div>
            <div className="jc-chips start">{[240, 150, 190].map((w, i) => <Sk key={i} w={w} h={34} r={999} />)}</div>
            <div className="jc-wide"><Sk h={52} r={999} /></div>
          </section>
          <div className="jc-or"><span className="jb-lab">Or start from</span><i /></div>
          <div className="jc-picks">{[0, 1, 2].map((i) => <div key={i} className="jb-glass jc-pick"><Sk w={60} h={10} /><Sk w="70%" h={15} /><Sk w="95%" h={12} /><Sk w="80%" h={12} /><Sk w={90} h={14} r={4} /></div>)}</div>
          <div className="jc-ends"><span className="jc-end"><Sk w={150} h={12} /></span><span className="jc-end dash"><Sk w={150} h={12} /></span></div>
        </div>
      </div>
      <div className="jc-pfoot" aria-hidden="true"><Sk h={48} r={999} /></div>
    </Status>
  );
}

/** The job library: breadcrumb, title, the legend and filter, then a grid of job cards by department. */
export function LibrarySkel() {
  return (
    <Status className="dp jb lb">
      <JbHead crumb title="Job library" sub={["70%"]} />
      <div className="lb-top" aria-hidden="true"><Sk w={260} h={12} /></div>
      <nav className="lb-tabs" aria-hidden="true"><Sk w={72} h={36} r={999} /><Sk w={130} h={36} r={999} /></nav>
      {[3, 2].map((n, g) => (
        <section key={g} className="lb-group" aria-hidden="true">
          <Sk w={90} h={11} />
          <div className="lb-grid">{Array.from({ length: n }, (_, i) => <div key={i} className="jb-glass lb-card" style={{ display: "flex", flexDirection: "column", gap: 10 }}><Sk w="60%" h={16} /><Sk w="90%" /><Sk w="70%" /><Sk w={90} h={16} r={4} /></div>)}</div>
        </section>
      ))}
    </Status>
  );
}

/** One library job: breadcrumb, title and why, its steps, and the What it needs / Make it yours boxes. */
export function LibraryJobSkel() {
  return (
    <Status className="dp jb lb">
      <JbHead crumb title={null} sub={["85%", "60%"]} />
      <div className="tm-cols" aria-hidden="true">
        <section className="tm-main jb-glass tm-box">
          <Sk w={70} h={11} />
          {[0, 1, 2, 3, 4].map((i) => <div key={i} style={{ display: "flex", gap: 14, alignItems: "center", padding: "6px 0" }}><Sk w={18} h={18} r={5} /><div style={{ flex: 1, display: "flex", flexDirection: "column", gap: 6 }}><Sk w="45%" h={15} /><Sk w="75%" h={12} /></div></div>)}
        </section>
        <aside className="tm-side">
          <section className="jb-glass tm-box"><Sk w="50%" h={11} /><Sk w="90%" /><Sk w="70%" /></section>
          <section className="jb-glass tm-box"><Sk w="50%" h={11} /><Sk w="90%" /><Sk h={44} r={999} /></section>
        </aside>
      </div>
    </Status>
  );
}

/** Team: the title, an offer or two, and the teammates. */
export function TeamSkel() {
  return (
    <Status className="dp jb tm">
      <JbHead title="Team" sub={["80%"]} />
      <section className="tm-list" aria-hidden="true">
        <Sk w={110} h={11} />
        {[0, 1].map((i) => <div key={i} className="jb-glass tm-box"><div style={{ display: "flex", gap: 12, alignItems: "center" }}><Sk w={38} h={38} r={12} /><div style={{ flex: 1, display: "flex", flexDirection: "column", gap: 6 }}><Sk w="35%" h={16} /><Sk w="55%" h={12} /></div></div><Sk w={180} h={24} r={999} /></div>)}
      </section>
    </Status>
  );
}

/** One teammate: breadcrumb, its badge and name, How it works and Record, and the side boxes. */
export function TeammateSkel() {
  return (
    <Status className="dp jb tm">
      <nav className="jb-crumb" aria-hidden="true"><Sk w={140} h={12} /></nav>
      <div className="jb-head" aria-hidden="true">
        <Sk w={56} h={56} r={16} />
        <div className="jb-title"><h1><Sk w="min(260px, 60vw)" h={34} r={10} /></h1><div style={{ marginTop: 6 }}><Sk w="min(340px, 70vw)" /></div></div>
      </div>
      <div className="tm-cols" aria-hidden="true">
        <div className="tm-main">
          <section className="jb-glass tm-box"><Sk w={90} h={11} /><Sk w="85%" /><Sk w={180} h={24} r={999} /><Sk h={44} r={999} /></section>
          <section className="jb-glass tm-box"><Sk w={140} h={11} /><div style={{ display: "grid", gridTemplateColumns: "repeat(4, 1fr)", gap: 12 }}>{[0, 1, 2, 3].map((i) => <Sk key={i} h={40} r={10} />)}</div><Sk h={22} r={6} /></section>
        </div>
        <aside className="tm-side">
          <section className="jb-glass tm-box"><Sk w="40%" h={11} /><Sk h={54} r={14} /></section>
          <section className="jb-glass tm-box"><Sk w="50%" h={11} /><Sk w="90%" /><Sk h={44} r={999} /></section>
        </aside>
      </div>
    </Status>
  );
}
