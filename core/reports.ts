import "server-only";
// A department's or the company's saved reports, read for Claude's get_report (docs/operator-mcp.md). Nothing writes new
// ones since the clean slate (decided 2026-12-15): departments are only labels on jobs, with no heads to pay for a writing.
import { db } from "@/core/db";
import type { CoLine, Line, ReportPeriod } from "@/core/report-rules";

export interface Report { period: ReportPeriod; day: string; lines: (Line | CoLine)[]; runCount: number; dropped: number; costUsd: number; writtenAt: string; writerRun: string | null }

/** The newest report of each period for a department, or for the company (COMPANY_SCOPE); null for a period with none. */
export async function latestReports(deptId: string): Promise<Record<ReportPeriod, Report | null>> {
  const read = async (period: ReportPeriod): Promise<Report | null> => {
    const { data, error } = await db().from("reports").select("period, day, lines, run_count, dropped, cost_usd, written_at, writer_run")
      .eq("scope", deptId).eq("period", period).order("day", { ascending: false }).limit(1).maybeSingle();
    if (error || !data) return null;
    return {
      period, day: data.day as string, lines: Array.isArray(data.lines) ? (data.lines as (Line | CoLine)[]) : [], runCount: Number(data.run_count) || 0,
      dropped: Number(data.dropped) || 0, costUsd: Number(data.cost_usd) || 0, writtenAt: data.written_at as string, writerRun: (data.writer_run as string | null) ?? null,
    };
  };
  const [day, week] = await Promise.all([read("day"), read("week")]);
  return { day, week };
}
