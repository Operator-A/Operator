// Today's Overview tab (overview slice 3; the Company page, renamed Today in inbox slice 1): the Inbox strip on top
// (dashboard/components/inboxStrip.tsx), the company report (written from the department reports, each line with a chip to the
// department line's run, then action items), the Scoreboard (scoreboard slice 2: a row per agent on duty, in place of
// runs per day by department and the department cards, which the Departments tab and the sidebar already list), four
// tiles and revenue per day. It only draws: every number arrives worked out (dashboard/company-overview-rules.ts) and every
// report line arrives already checked against the department lines it cites (core/report-rules.ts).
import Link from "next/link";
import type { OvReport } from "@/dashboard/overview-rules";
import { Report } from "./overview";
import { ColHeadline, ColumnChart, colPoints } from "@/dashboard/components/charts";
import { ChartHover } from "@/dashboard/components/chartHover";
import type { ColHead, ColView } from "@/core/chart-rules";

export interface CoTile { label: string; value: string; unit?: string; sub: string; empty?: boolean; href?: string }
export interface CompanyOverviewData {
  report: OvReport;
  tiles: CoTile[];
  rev: { view: ColView; head: ColHead }; revGaps: boolean; revNote: string | null; revEmpty: boolean;
}

export function CompanyOverview({ d, write, before, after, goalTile, board, inbox, projects }: { d: CompanyOverviewData; write: React.ReactNode; before?: React.ReactNode; after?: React.ReactNode; goalTile: React.ReactNode; board: React.ReactNode; inbox: React.ReactNode; projects?: React.ReactNode }) {
  return (
    <div className="dp-scroll">
      <div className="ov co-ov">
        {before}
        {/* the Inbox strip (inbox slice 1): the first few cards with a quick button, in place of What needs you; it streams in its own frame */}
        {inbox}

        {/* the Scoreboard (scoreboard slice 2): a row per agent on duty, behind first; it streams in its own frame */}
        {board}

        {/* Projects (projects slice 1): up to four active projects, the ones that need a look first; it streams in its own frame */}
        {projects}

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
                <ColHeadline head={d.rev.head} />
                <ColumnChart className="co-rev" view={d.rev.view} height={REV_H} padding={0.25} label={`Revenue per day for 30 days: ${d.rev.head.big}${d.revGaps ? "; some days have no reading" : ""}`}
                  hover={<ChartHover pts={colPoints(d.rev.view, REV_H, 0.25)} height={REV_H - 24} ring={false} />} />
                <div className="ov-legend"><span><i className="ok" />Revenue that day</span>{d.rev.view.avg.length > 1 && <span><i className="avg" />7-day average</span>}{d.revGaps && <span><i className="gap" />No reading</span>}</div>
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

const REV_H = 196;
