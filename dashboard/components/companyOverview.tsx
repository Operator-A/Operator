// The Company page's Overview tab (overview slice 3), built to the approved canvas's Company artboard: what needs you
// across departments, the company report (written from the department reports, each line with a chip to the
// department line's run, then action items), the Scoreboard (scoreboard slice 2: a row per agent on duty, in place of
// runs per day by department and the department cards, which the Departments tab and the sidebar already list), four
// tiles and revenue per day. It only draws: every number arrives worked out (dashboard/company-overview-rules.ts) and every
// report line arrives already checked against the department lines it cites (core/report-rules.ts).
import Link from "next/link";
import type { OvReport } from "@/dashboard/overview-rules";
import { Report } from "./overview";

export interface CoNeed { kind: string; cls: "yel" | "red" | "acc" | "mint"; dept: string; title: string; sub: string; href: string; btn: string }
export interface CoTile { label: string; value: string; unit?: string; sub: string; empty?: boolean; href?: string }
export interface CoRevBar { key: string; pct: number | null; tip: string }
export interface CompanyOverviewData {
  needs: CoNeed[];
  report: OvReport;
  tiles: CoTile[];
  rev: CoRevBar[]; revLabels: [string, string, string]; revNote: string | null; revEmpty: boolean;
}

export function CompanyOverview({ d, write, before, after, goalTile, board }: { d: CompanyOverviewData; write: React.ReactNode; before?: React.ReactNode; after?: React.ReactNode; goalTile: React.ReactNode; board: React.ReactNode }) {
  return (
    <div className="dp-scroll">
      <div className="ov co-ov">
        {before}
        {d.needs.length > 0 && (
          <section className="ov-card co-ov-needs" aria-label="Needs you">
            {d.needs.map((n, i) => (
              <div key={i} className="co-ov-need">
                <span className={`ov-kind ${n.cls}`}>{n.kind}</span>
                <span className="co-ov-dept">{n.dept}</span>
                <span className="ov-need-t"><b>{n.title}</b> {n.sub}</span>
                <Link href={n.href} scroll={false} className="dp-btn">{n.btn}</Link>
              </div>
            ))}
          </section>
        )}

        {/* the Scoreboard (scoreboard slice 2): a row per agent on duty, behind first; it streams in its own frame */}
        {board}

        <div className="ov-top">
          <Report r={d.report} write={write} />
          <div className="ov-tiles">
            {d.tiles.map((t) => {
              const body = <><span className="ov-tl">{t.label}</span><b className={t.empty ? "sm" : undefined}>{t.value}{t.unit && <span className="co-unit"> {t.unit}</span>}</b><span className="ov-ts">{t.sub}</span></>;
              return t.href ? <Link key={t.label} href={t.href} className="ov-card ov-tile">{body}</Link> : <div key={t.label} className="ov-card ov-tile">{body}</div>;
            })}
            {goalTile}
          </div>
        </div>

        <div className="ov-charts co-charts">
          <figure className="ov-card ov-fig">
            <figcaption><b>Revenue per day</b><span>last 30 days, from the daily numbers</span></figcaption>
            {d.revEmpty ? <p className="ov-empty">No daily numbers saved in the last 30 days. They come from the daily numbers job once a store is connected.</p> : (
              <>
                <div className="co-rev" role="img" aria-label={`Revenue per day for 30 days${d.revNote ? "; some days have no reading" : ""}`}>
                  {d.rev.map((b) => (
                    <div key={b.key} className="co-revbar" title={b.tip}>
                      {b.pct == null ? <i className="none" /> : <i style={{ height: b.pct > 0 ? `${Math.max(2, b.pct)}%` : "0px" }} />}
                    </div>
                  ))}
                </div>
                <div className="ov-axis"><span>{d.revLabels[0]}</span><span>{d.revLabels[1]}</span><span>{d.revLabels[2]}</span></div>
              </>
            )}
            {d.revNote && <div className="ov-foot">{d.revNote}</div>}
          </figure>

        </div>

        {after}
      </div>
    </div>
  );
}
