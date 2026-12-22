// Each page's loading screen (decided 2026-12-15, docs/speed.md "Loading screens match their pages"): the page's own
// outer frame, with its wrapper classes, its fixed title and the layout of its cards, and grey bars where its words come
// from data. A loading screen reads nothing and calls nothing: it is the line Next.js pre-loads a page up to, so a tap
// shows it at once. check:skeletons keeps each one matched to its page (dashboard/skeleton-rules.ts).
import type { CSSProperties } from "react";

/** A grey placeholder bar or block. */
export function Sk({ w = "100%", h = 14, r = 7, style }: { w?: number | string; h?: number; r?: number; style?: CSSProperties }) {
  return <span className="skel" aria-hidden="true" style={{ width: w, height: h, borderRadius: r, flex: "none", ...style }} />;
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

/** For a page that draws its parts straight into the column (a fragment): no box of its own, the parts sit where the page's do. */
const Parts = ({ children }: { children: React.ReactNode }) => (
  <div style={{ display: "contents" }} role="status" aria-live="polite" aria-label="Loading">{children}</div>
);

const col = (gap = 6): CSSProperties => ({ display: "flex", flexDirection: "column", gap, flex: 1, minWidth: 0 });
const lines = (...ws: (number | string)[]) => ws.map((w, i) => <Sk key={i} w={w} h={i ? 12 : 15} />);
const BACK = <Sk w={36} h={36} r={999} />;

/** The Overview (Home): the map of departments' jobs as step squares, or the feed of job runs (decided 2026-12-21). */
export function OverviewSkel({ view }: { view: "map" | "feed" }) {
  // on a phone, New job is a round + at the end of the row (as the page draws it, NewJobPlus)
  const plus = <span className="ov-plus" style={{ background: "none" }}><Sk w={44} h={44} r={999} /></span>;
  const pills = (n: number) => Array.from({ length: n }, (_, i) => <Sk key={i} w={i ? 64 : 56} h={36} r={999} />);
  return (
    <Status className={`dp jb ov-page ${view}`}>
      <div className="jb-head">
        <div className="jb-title"><h1>Overview</h1><div style={{ marginTop: 6 }}><Sk w="min(460px, 80vw)" /></div></div>
        <Sk w={124} h={44} r={999} />
        <span className="ov-new"><Sk w={110} h={44} r={999} /></span>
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
                      <div className="ov-jhead"><span style={{ flex: 1, display: "flex", flexDirection: "column", gap: 6 }}><Sk w="45%" h={15} /><Sk w="60%" h={11} /></span><Sk w={80} h={22} r={999} /></div>
                      <div className="ov-steps">{Array.from({ length: 4 - (j % 2) }, (_, s) => <div key={s} className="ov-cell"><Sk w="var(--ov-sq, 44px)" h={44} r={12} style={{ height: "var(--ov-sq, 44px)" }} /><Sk w={56} h={10} /></div>)}</div>
                    </div>
                  ))}
                </section>
              ))}
            </div>
          </div>
        </div>
      ) : (
        <div className="of" aria-hidden="true">
          <div className="ov-bar of-bar"><div className="ov-tools">{pills(2)}{plus}</div></div>
          <div className="of-split">
            <div className="of-main">
              <div className="of-chips">{[48, 96, 80, 88].map((w, i) => <Sk key={i} w={w} h={36} r={999} />)}</div>
              <div className="of-day"><Sk w={60} h={12} /></div>
              <div className="of-cards">
                {[0, 1, 2].map((i) => (
                  <div key={i} className="of-card" style={{ animation: "none" }}>
                    <Sk w="55%" h={12} /><Sk w="85%" h={22} /><Sk w="95%" h={13} />
                    <div className="of-acts"><Sk w={110} h={44} r={999} /><Sk w={76} h={44} r={999} /></div>
                  </div>
                ))}
              </div>
            </div>
            <div className="of-rail"><div className="of-wk"><div className="of-wrow"><Sk w="70%" h={14} /></div><div className="of-wrow"><Sk w="80%" h={14} /></div><div className="of-wrow"><Sk w="60%" h={14} /></div></div></div>
          </div>
        </div>
      )}
    </Status>
  );
}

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

/** Activity: the title, the ops check beside spend, then the runs by day. */
export function ActivitySkel() {
  return (
    <Status className="stack act">
      <div style={col(4)}><h1 className="h1">Activity</h1><Sk w="min(320px, 70vw)" h={12} /></div>
      <div className="ops-grid" aria-hidden="true">
        <section className="ops"><div className="ops-head"><h2>Ops check</h2><Sk w={90} h={22} r={999} /></div>{[0, 1].map((i) => <Sk key={i} h={52} r={14} />)}<Sk w="45%" h={12} /></section>
        <section className="ops-spend"><div className="ops-sp-h"><h2>Spend</h2></div><Sk w={120} h={30} r={8} /><Sk w="70%" h={12} /><Sk h={70} r={10} /></section>
      </div>
      <section className="card act-runs" aria-hidden="true">
        <div className="row wrap" style={{ gap: 10 }}><span className="card-t">Runs</span></div>
        <div className="act-fil">{[48, 80, 70, 74].map((w, i) => <Sk key={i} w={w} h={30} r={999} />)}</div>
        <Sk w={80} h={11} />
        {[0, 1, 2, 3, 4].map((i) => <div key={i} className="act-run"><Sk w={44} h={12} /><span style={col()}>{lines("40%", "85%")}</span><Sk w={60} h={20} r={999} /></div>)}
      </section>
    </Status>
  );
}

/** Connections: the title and Find a tool, Tools / Claude tasks, the legend, and the grid of tiles. */
export function ConnectionsSkel() {
  return (
    <Parts>
      <div className="cg-head"><div><h1 className="h1">Connections</h1><Sk w="min(360px, 70vw)" h={12} /></div><Sk w={110} h={36} r={999} /></div>
      <nav className="cg-tabs" aria-hidden="true"><Sk w={84} h={34} r={999} /><Sk w={120} h={34} r={999} /></nav>
      <div className="cg-legend" aria-hidden="true">{[120, 170, 150].map((w, i) => <Sk key={i} w={w} h={12} />)}</div>
      <div className="cg-grid" aria-hidden="true">{Array.from({ length: 8 }, (_, i) => <div key={i} className="cg-tile"><span className="cg-top"><Sk w={36} h={36} r={10} /><span style={col(5)}>{lines("60%", "80%")}</span></span><Sk w="70%" h={12} /><Sk w={80} h={22} r={999} /></div>)}</div>
    </Parts>
  );
}

/** A connection's page: back, its mark, name and state, three numbers at a glance, its tabs, then its tools in groups. */
export function ConnectionSkel() {
  return (
    <Status className="cx">
      <span className="cx-back" aria-hidden="true"><Sk w={110} h={14} /></span>
      <section className="cx-head" aria-hidden="true">
        <div className="cx-top"><Sk w={44} h={44} r={12} /><div className="cx-title" style={col()}><Sk w="min(220px, 50vw)" h={26} r={8} /><Sk w="80%" h={12} /></div><Sk w={86} h={26} r={999} /></div>
        <div className="cx-glance">{[0, 1, 2].map((i) => <div key={i}><Sk w="60%" h={11} /><Sk w={40} h={22} r={6} style={{ margin: "6px 0" }} /><Sk w="80%" h={11} /></div>)}</div>
        <nav className="cx-tabs"><Sk w={60} h={16} /><Sk w={70} h={16} /></nav>
      </section>
      {[3, 2].map((n, g) => (
        <section key={g} className="cx-group" aria-hidden="true">
          <div className="cx-gh"><Sk w={90} h={18} /><Sk w="50%" h={12} /></div>
          <div className="cx-list">{Array.from({ length: n }, (_, i) => <div key={i} className="cx-row" style={{ display: "flex", gap: 12, alignItems: "center", padding: "14px 16px" }}><span style={col()}>{lines("40%", "70%")}</span><Sk w={96} h={32} r={999} /></div>)}</div>
        </section>
      ))}
    </Status>
  );
}

/** An AI page (Claude, models, gateway, live events): back, its name and line, then its card. */
export function AiSkel() {
  return (
    <Status className="cx">
      <span className="cx-back" aria-hidden="true"><Sk w={110} h={14} /></span>
      <div className="cx-title" aria-hidden="true" style={col()}><Sk w="min(200px, 50vw)" h={30} r={8} /><Sk w="min(420px, 80vw)" h={12} /></div>
      <section className="card" aria-hidden="true" style={{ gap: 12 }}><Sk w="40%" h={16} /><Sk w="90%" /><Sk w="70%" /><Sk h={44} r={12} /><Sk w={130} h={40} r={999} /></section>
    </Status>
  );
}

/** Claude tasks: the Connections title, Tools / Claude tasks, then the tasks. */
export function ClaudeTasksSkel() {
  return (
    <Status className="cx">
      <div className="cx-title" style={col(4)}><h1 className="h1">Connections</h1><Sk w="min(340px, 70vw)" h={12} /></div>
      <nav className="cg-tabs" aria-hidden="true"><Sk w={84} h={34} r={999} /><Sk w={120} h={34} r={999} /></nav>
      <section className="card" aria-hidden="true" style={{ gap: 12 }}><Sk w="35%" h={16} /><Sk w="85%" h={12} />{[0, 1].map((i) => <div key={i} className="rule" style={{ display: "flex", gap: 12, alignItems: "center", padding: "10px 0" }}><span style={col()}>{lines("35%", "60%")}</span><Sk w={70} h={24} r={999} /></div>)}<Sk w={130} h={40} r={999} /></section>
    </Status>
  );
}

/** Add a server: back, then the form card. */
export function AddServerSkel() {
  return (
    <Status className="cx">
      <span className="cx-back" aria-hidden="true"><Sk w={110} h={14} /></span>
      <section className="card" aria-hidden="true" style={{ gap: 12 }}><Sk w="40%" h={20} r={8} /><Sk w="85%" h={12} />{[0, 1].map((i) => <div key={i} style={col()}><Sk w={90} h={11} /><Sk h={44} r={12} /></div>)}<Sk w={130} h={40} r={999} /></section>
    </Status>
  );
}

/** Find a tool: crumb, title and line, then its numbered ways, each a card of rows. */
export function FindToolSkel() {
  return (
    <Parts>
      <div className="stack" style={{ gap: 8 }}><Sk w={150} h={12} /><h1 className="h1">Find a tool</h1><Sk w="min(520px, 85vw)" h={12} /></div>
      {[3, 1, 2].map((n, g) => (
        <div key={g} style={{ display: "contents" }}>
          <Sk w={200} h={14} />
          <div className="card" aria-hidden="true" style={{ gap: 10 }}>{Array.from({ length: n }, (_, i) => <div key={i} className="row rule" style={{ gap: 12, padding: "8px 0" }}><Sk w={24} h={24} r={7} /><span style={col(5)}>{lines("30%", "65%")}</span></div>)}</div>
        </div>
      ))}
    </Parts>
  );
}

/** The Handbook: title and line, then its chapter cards. */
export function HandbookSkel() {
  return (
    <Status className="dp hb">
      <div className="hb-head"><div className="hb-hl"><h1>Handbook</h1><Sk w="min(360px, 70vw)" h={12} /></div></div>
      <div className="hb-grid" aria-hidden="true">
        {[0, 1, 2, 3].map((i) => <div key={i} className="hb-card"><span style={{ display: "flex", justifyContent: "space-between" }}><Sk w="45%" h={17} /><Sk w={76} h={20} r={999} /></span><Sk w="90%" h={12} /><Sk w="70%" h={12} /><Sk w={110} h={11} style={{ marginTop: "auto" }} /></div>)}
      </div>
      <section className="rl-depts" aria-hidden="true"><div className="rl-dh"><Sk w={150} h={22} r={8} /><Sk w="min(560px, 90%)" h={12} /></div><div className="rl-dgrid">{[0, 1, 2].map((i) => <div key={i} className="rl-dt"><Sk w="50%" h={18} /><Sk w="90%" h={12} /><Sk w="60%" h={11} /></div>)}</div></section>
      <div className="hb-card" aria-hidden="true"><Sk w={120} h={15} /><Sk w="85%" h={12} />
      </div>
    </Status>
  );
}

/** A rules page (saved rules slice 1): a department's or a job's. The crumb, the title, then the rules beside their side boxes. */
export function RulesSkel() {
  return (
    <Status className="dp rl">
      <span className="rl-crumb" aria-hidden="true"><Sk w={180} h={13} /></span>
      <div className="rl-head" aria-hidden="true"><div className="rl-hl"><Sk w="min(300px, 70vw)" h={34} r={10} /><Sk w="min(520px, 90%)" h={13} /></div></div>
      <div className="rl-cols" aria-hidden="true">
        <div className="rl-main"><section className="rl-page">{[0, 1, 2].map((i) => <div key={i} className="rl-part"><Sk w={90} h={11} /><Sk w="92%" /><Sk w="75%" /></div>)}</section></div>
        <aside className="rl-side"><section className="rl-box"><Sk w="50%" h={15} /><Sk w="85%" h={12} /><Sk w="70%" h={12} /></section><section className="rl-dark"><Sk w="60%" h={15} /><Sk w="80%" h={12} /></section></aside>
      </div>
    </Status>
  );
}

/** One handbook section: back, the chapter line, its title and buttons, then the page beside its rail. */
export function HandbookSectionSkel() {
  return (
    <Status className="dp hbs">
      <header className="hb-sh" aria-hidden="true">{BACK}<div className="hb-hl" style={col()}><Sk w={140} h={11} /><Sk w="min(260px, 100%)" h={30} r={8} /><Sk w="min(340px, 100%)" h={12} /></div><div className="bbp-btns"><Sk w={120} h={40} r={999} /></div></header>
      <div className="hbs-main" aria-hidden="true">
        <section className="hbs-doc">{[0, 1, 2].map((i) => <div key={i} style={col(8)}><Sk w={110} h={11} /><Sk w="95%" /><Sk w="80%" /></div>)}</section>
        <aside className="hbs-rail"><section className="hbs-card" style={col(10)}><Sk w="40%" h={11} /><Sk w="85%" h={12} /><Sk w="70%" h={12} /></section></aside>
      </div>
    </Status>
  );
}

/** A handbook chapter (Policies, Voice and the rest): back, its title, how many are kept, then its section cards. Products
 *  has its own page (collections and products beside each other). */
export function ChapterSkel({ products }: { products: boolean }) {
  const head = (title: React.ReactNode) => <div className="hb-sh">{BACK}<div className="hb-hl"><span className="bb-lab">Handbook</span><h1>{title}</h1></div></div>;
  if (products) return (
    <Status className="dp hbs hbp">
      <div className="hb-sh">{BACK}<div className="hb-hl"><span className="bb-lab">Handbook</span><h1>Products and prices</h1></div></div>
      <div className="hbp-main" aria-hidden="true">{[0, 1].map((c) => <div key={c} style={col(14)}>{[0, 1].map((i) => <section key={i} className="hbp-card" style={col(10)}><Sk w="50%" h={15} /><div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>{[90, 70, 110].map((w, j) => <Sk key={j} w={w} h={34} r={999} />)}</div></section>)}</div>)}</div>
    </Status>
  );
  return (
    <Status className="dp hb bb">
      {head(<Sk w="min(220px, 50vw)" h={30} r={8} />)}
      <section className="bb-head" aria-hidden="true"><div className="bb-hl" style={col(8)}><Sk w={200} h={22} r={8} /><Sk w="80%" h={12} /><Sk h={8} r={99} /></div><Sk w={140} h={44} r={999} /></section>
      <div className="bb-grid" aria-hidden="true">{[0, 1, 2, 3, 4, 5].map((i) => <div key={i} className="bb-card"><Sk w={60} h={22} r={999} /><Sk w="55%" h={17} /><Sk w="90%" h={12} /><Sk w="65%" h={12} /></div>)}</div>
    </Status>
  );
}

/** The handbook interview: back, the section and its question dots, then the chat beside its questions. */
export function InterviewSkel() {
  return (
    <Status className="dp bbi">
      <div className="bbi-head" aria-hidden="true">{BACK}<div className="bbi-ht" style={col(5)}><Sk w={140} h={11} /><Sk w={180} h={18} /><Sk w={120} h={8} /></div><Sk w={150} h={36} r={999} /></div>
      <div className="bbi-body" aria-hidden="true">
        <div className="bbi-main" style={col(14)}>{["70%", "45%", "60%"].map((w, i) => <div key={i} style={{ display: "flex", gap: 10, justifyContent: i === 1 ? "flex-end" : "flex-start" }}>{i !== 1 && <Sk w={32} h={32} r={999} />}<Sk w={w} h={i === 1 ? 44 : 64} r={18} /></div>)}<Sk h={52} r={18} style={{ marginTop: "auto" }} /></div>
        <aside className="bbi-rail"><div className="bbi-rs" style={col(10)}><Sk w={80} h={11} /><Sk h={6} r={99} />{[0, 1, 2, 3].map((i) => <Sk key={i} w={`${85 - i * 8}%`} h={12} />)}</div></aside>
      </div>
    </Status>
  );
}

/** The handbook walk (setup's step through the sections): where you are, the section steps, then the section beside its rail. */
export function WalkSkel() {
  return (
    <Status className="dp bw">
      <div className="bw-top" aria-hidden="true"><Sk w={180} h={12} /></div>
      <div className="bw-line" aria-hidden="true"><i style={{ width: "4%" }} /></div>
      <nav className="bw-steps" aria-hidden="true">{[90, 110, 80, 100].map((w, i) => <Sk key={i} w={w} h={30} r={999} />)}</nav>
      <div className="bw-body" aria-hidden="true">
        <section className="bw-main"><div className="bw-h" style={col()}><Sk w="min(240px, 55vw)" h={30} r={8} /><Sk w={220} h={12} /></div><Sk h={64} r={18} /><Sk w="70%" h={44} r={18} /><Sk h={52} r={18} /></section>
        <aside className="bw-rail"><div className="bw-panel" style={col(10)}><Sk w="50%" h={11} />{[0, 1, 2].map((i) => <Sk key={i} w={`${85 - i * 10}%`} h={12} />)}</div></aside>
      </div>
    </Status>
  );
}

/** The Inbox: its title, chips and cards, and the open card beside them. On a phone a link with ?open= shows only the open
 *  card, as the page does (data-picked). */
export function InboxSkel({ picked }: { picked: boolean }) {
  return (
    <div className="dp ibx" data-picked={picked ? "1" : "0"} role="status" aria-live="polite" aria-label="Loading">
      <div className="ibx-head"><h1>Inbox</h1><Sk w={180} h={12} /><span className="ibx-sp" /><span className="ibx-chips" aria-hidden="true" style={{ display: "flex", gap: 6 }}>{[70, 64, 84].map((w, i) => <Sk key={i} w={w} h={32} r={999} />)}</span></div>
      <div className="ibx-grid" aria-hidden="true">
        <section className="ibx-list">{[0, 1, 2, 3].map((i) => <div key={i} className={"ibx-row" + (i === 0 && picked ? " on" : "")}><Sk w={36} h={36} r={999} /><span className="ibx-rt" style={col(5)}><Sk w={120} h={11} /><Sk w="85%" h={15} /><Sk w={90} h={11} /></span></div>)}</section>
        <section className="ibx-open">
          <span className="ibx-back"><Sk w={70} h={14} /></span>
          <div className="ibx-dh"><Sk w={44} h={44} r={999} /><span style={col(6)}><Sk w={150} h={12} /><Sk w="70%" h={22} r={8} /></span></div>
          <Sk w="90%" /><Sk w="75%" /><Sk h={120} r={14} />
          <div className="ibx-foot" style={{ display: "flex", gap: 8 }}><span className="ibx-sp" /><Sk w={90} h={44} r={999} /><Sk w={110} h={44} r={999} /></div>
        </section>
      </div>
    </div>
  );
}

/** A run's replay: the dark card (who, title, state, numbers), the brief, then the cards below. */
export function RunSkel() {
  const dim = { background: "#2A2A30" };
  return (
    <Parts>
      <div className="card dark" aria-hidden="true" style={{ borderRadius: 24, padding: 24, gap: 20 }}>
        <div className="row wrap" style={{ gap: 14 }}><Sk w={48} h={48} r={999} style={dim} /><div style={{ ...col(8), minWidth: 200 }}><Sk w={180} h={11} style={dim} /><Sk w="min(360px, 60vw)" h={22} r={8} style={dim} /></div><Sk w={90} h={28} r={999} style={dim} /></div>
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(150px, 1fr))", gap: 16 }}>{[0, 1, 2, 3].map((i) => <div key={i} style={col(6)}><Sk w={70} h={11} style={dim} /><Sk w={90} h={20} r={6} style={dim} /></div>)}</div>
        <Sk h={6} r={99} style={dim} />
      </div>
      <div className="card" aria-hidden="true" style={{ gap: 12 }}><Sk w="60%" h={18} /><Sk w="90%" /><Sk w="75%" /><Sk w="55%" /></div>
      <div className="card" aria-hidden="true" style={{ gap: 12 }}><Sk w="35%" h={15} /><Sk h={16} r={99} />{[0, 1, 2].map((i) => <Sk key={i} w={`${70 - i * 10}%`} h={12} />)}</div>
    </Parts>
  );
}

/** A Settings section, inside Settings' own title and menu: the section's heading, then its cards of rows. */
export function SettingsSkel() {
  return (
    <Parts>
      <div className="set-head" aria-hidden="true"><Sk w={140} h={20} r={7} /><Sk w="min(420px, 80%)" h={12} /></div>
      {[3, 2].map((n, c) => <div key={c} className="card set-card pad" aria-hidden="true" style={{ gap: 0 }}>{Array.from({ length: n }, (_, i) => <div key={i} className={"set-row" + (i ? " rule" : "")}><span style={col(5)}>{lines("35%", "70%")}</span><Sk w={110} h={36} r={999} /></div>)}</div>)}
    </Parts>
  );
}

/** Skills: the title and buttons, search and filters, then the skill tiles. */
export function SkillsSkel() {
  return (
    <Status className="dp sk">
      <header className="sk-head"><span className="sk-hl"><h1>Skills</h1><Sk w="min(380px, 70vw)" h={12} /></span><span className="sk-sp" /><span className="sk-browse" style={{ background: "none", border: 0, padding: 0 }}><Sk w={104} h={40} r={999} /></span><Sk w={104} h={40} r={999} /></header>
      <div className="sk-bar" aria-hidden="true"><span className="sk-search"><Sk h={42} r={999} /></span><span className="sk-filters" style={{ display: "flex" }}>{[44, 62, 72, 92].map((w, i) => <Sk key={i} w={w} h={36} r={999} />)}</span></div>
      <SkillTiles />
      <span className="sk-browse-link" aria-hidden="true"><Sk w={190} h={12} style={{ margin: "0 auto" }} /></span>
    </Status>
  );
}

function SkillTiles() {
  return <div className="sk-grid" aria-hidden="true">{Array.from({ length: 6 }, (_, i) => <div key={i} className="sk-tile"><span className="sk-tile-top"><Sk w={56} h={18} r={999} /><span className="sk-v"><Sk w={22} h={12} /></span></span><span className="sk-tile-t"><Sk w="65%" h={16} /></span><span className="sk-tile-w"><Sk w="90%" h={12} /><Sk w="70%" h={12} style={{ marginTop: 6 }} /></span><span className="sk-tile-foot"><Sk w={70} h={12} /><span className="sk-sp" /><Sk w={70} h={12} /></span></div>)}</div>;
}

/** One skill, or New skill: back to Skills, its source, title and when to use it, then Steps beside the agents with it. */
export function SkillSkel({ isNew }: { isNew: boolean }) {
  const steps = <section className="sk-card" aria-hidden="true"><span className="sk-ch" style={col(6)}><Sk w={60} h={16} /><Sk w="60%" h={12} /></span>{[0, 1, 2, 3].map((i) => <Sk key={i} w={`${92 - i * 9}%`} />)}</section>;
  return (
    <Status className="dp sk">
      <span className="sk-back"><Sk w={60} h={14} /></span>
      <header className="sk-head top" aria-hidden="true"><span className="sk-hl" style={col(8)}><Sk w={120} h={20} r={999} />{isNew ? <h1>New skill</h1> : <Sk w="min(320px, 60vw)" h={32} r={8} />}{!isNew && <Sk w="min(420px, 75vw)" h={12} />}</span><Sk w={90} h={40} r={999} /></header>
      {isNew ? steps : (
        <div className="sk-cols" aria-hidden="true">
          <div className="sk-col">{steps}<section className="sk-card"><Sk w={50} h={16} /><span style={{ display: "flex", gap: 6 }}>{[70, 90].map((w, i) => <Sk key={i} w={w} h={26} r={999} />)}</span></section></div>
          <div className="sk-col"><section className="sk-card">{[0, 1, 2].map((i) => <div key={i} style={{ display: "flex", gap: 10, alignItems: "center" }}><span style={col()}>{lines("45%", "70%")}</span><Sk w={44} h={26} r={999} /></div>)}</section><section className="sk-card"><Sk w="40%" h={22} r={6} /><Sk w="70%" h={12} /></section></div>
        </div>
      )}
    </Status>
  );
}

/** Browse more: back to Skills, its title, Built-in / Community, then the skills to add. */
export function BrowseSkillsSkel() {
  return (
    <Status className="dp sk">
      <span className="sk-back"><Sk w={60} h={14} /></span>
      <header className="sk-head"><span className="sk-hl"><h1>Browse more</h1><Sk w="min(380px, 70vw)" h={12} /></span></header>
      <div className="sk-tabs" aria-hidden="true" style={{ display: "flex", gap: 6 }}><Sk w={90} h={34} r={999} /><Sk w={110} h={34} r={999} /></div>
      <Sk w="50%" h={12} />
      <SkillTiles />
    </Status>
  );
}
