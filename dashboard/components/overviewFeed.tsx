"use client";
// The Overview's Feed (docs/overview.md, Overview feed slice 2, the approved mockup's Feed boards, decided 2026-12-21; its
// cards as the clearer run cards mockup, decided 2026-12-22): one card per job run, newest first under day headings, the
// filter chips, and How the jobs did this week (its share bar is visx, the shared SplitBar) (on All; a right rail on a wide
// screen). Each card: what happened, what the run did (✓), didn't (–) and what got in its way (!), one next step, See each
// step, Ask. Code worked out every card (core/overview-feed-rules.ts); this file only filters, folds and asks. An answer is
// a model's words, and says so. Ask is Ask about this run (run feed slice 3): the same action, caps and checks as on the
// run's own feed. Run again and Run it for real are the job's Run (StartRun), the same action and preflight.
import Link from "next/link";
import { useState, useTransition } from "react";
import { askJobRun } from "@/dashboard/jobmapActions";
import { SplitBar } from "@/dashboard/components/charts";
import { StartRun } from "@/dashboard/components/jobsClient";
import { feedKeeps, type FeedCard, type FeedDay, type FeedWeek } from "@/core/overview-feed-rules";
import { RunLines } from "@/dashboard/components/recapThumb";
import { DeptReportCard } from "@/dashboard/components/deptReport";
import type { FeedCardReport } from "@/core/dept-report-rules";

const TONE: Readonly<Record<string, string>> = { good: "good", bad: "bad", muted: "" };

export function OverviewFeed({ days, filters, week, canAsk, reports = {} }: {
  days: readonly FeedDay[]; filters: readonly { key: string; label: string; n: number }[]; week: FeedWeek | null;
  /** an approver: may ask about a run, and write a department's report */ canAsk: boolean;
  /** each department's newest report (department reports slice 1): a department chip shows its report card above the runs */
  reports?: Readonly<Record<string, FeedCardReport>>;
}) {
  const [f, setF] = useState("all");
  const shown = days.map((d) => ({ ...d, cards: d.cards.filter((c) => feedKeeps(c, f)) })).filter((d) => d.cards.length);
  const weekBox = week && f === "all" ? <Week w={week} /> : null;
  return (
    <div className="of">
      <div className="of-split">
        <div className="of-main">
          <div role="group" aria-label="Show" className="of-chips">
            {filters.map((x) => (
              <button key={x.key} type="button" className={`of-fc${f === x.key ? " on" : ""}`} aria-pressed={f === x.key} onClick={() => setF(x.key)}>
                {x.label}{x.n > 0 && <b> {x.n}</b>}
              </button>
            ))}
          </div>
          {f.startsWith("d:") && <DeptReportCard key={f} dept={f.slice(2)} last={reports[f.slice(2)] ?? null} canWrite={canAsk} />}
          {f === "all" && filters.some((x) => x.key.startsWith("d:")) && <p className="of-hint">Tap a department above for its report.</p>}
          {!shown.length && <p className="of-empty">{f === "you" ? "Nothing waits on you. Every run that needs you shows here." : "No runs in the last 7 days. Start a job from Jobs and its run shows here."}</p>}
          {shown.map((d, i) => (
            <section key={d.day} aria-label={d.label}>
              <h2 className="of-day">{d.label}</h2>
              <div className="of-cards">{d.cards.map((c) => <Card key={c.runId} c={c} canAsk={canAsk} />)}</div>
              {i === 0 && weekBox && <div className="of-week-in">{weekBox}</div>}
            </section>
          ))}
          <p className="of-foot">The last 7 days. Older runs are on each job’s Runs tab.</p>
        </div>
        {weekBox && <aside className="of-rail" aria-label="This week">{weekBox}</aside>}
      </div>
    </div>
  );
}

function Card({ c, canAsk }: { c: FeedCard; canAsk: boolean }) {
  const [asking, setAsking] = useState(false);
  const [open, setOpen] = useState(false);
  const tone = c.gaps ? " gap" : "";
  return (
    <article className={`of-card s-${c.state}${tone}${c.practice ? " practice" : ""}${c.needs ? " needs" : ""}`} aria-label={c.job}>
      <div className="of-top">
        <span className="of-dot" aria-hidden="true" />
        <span className="of-who"><b>{c.job}</b> · {c.time}</span>
        {c.practice && <span className="of-chip practice">Practice</span>}
        <span className="of-chip">{c.chip}</span>
      </div>
      <h3 className="of-head"><Link href={c.href} title={c.summary ? "Written by AI from this run's steps; numbers checked in code" : undefined}>{c.head}</Link></h3>
      <RunLines lines={c.lines} />
      {c.pic && (
        // eslint-disable-next-line @next/next/no-img-element -- a short signed link from the private bucket, not a static asset
        <img className="of-pic" src={c.pic.url} alt={c.pic.name} loading="lazy" decoding="async" />
      )}
      {c.tiles.length > 0 && (
        <div className="of-tiles">
          {c.tiles.map((t) => <div key={t.label} className="of-tile"><span>{t.label}</span><b>{t.value}</b>{t.sub && <span className={TONE[t.tone ?? "muted"]}>{t.sub}</span>}</div>)}
        </div>
      )}
      {open && (
        <ol className="of-steps" aria-label="Each step">
          {c.steps.map((s) => <li key={s.n}><span className="of-sn">{s.n}</span><span className="of-st">{s.title}</span><span className={`of-ss ${s.tone}`}>{s.state}</span></li>)}
        </ol>
      )}
      <div className="of-acts">
        <button type="button" className="of-lk" aria-expanded={open} onClick={() => setOpen(!open)}>{open ? "Hide steps" : "See each step"}</button>
        <span className="of-gap" />
        {c.made && <Link href={c.made.href} className="of-pill of-made">{c.made.label}</Link>}
        {canAsk && (
          <button type="button" className="of-pill of-askb" aria-label="Ask about this run" aria-expanded={asking} onClick={() => setAsking(!asking)}>
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M4 5h11M4 5v12l3-3h8a2 2 0 0 0 2-2v-2" /><path d="M19 2l.8 2.2L22 5l-2.2.8L19 8l-.8-2.2L16 5l2.2-.8z" /></svg>
          </button>
        )}
        {c.act.start && canAsk
          ? <StartRun jobId={c.jobId} practice={c.act.start.practice} stay={{ title: c.job, label: c.act.label, className: "of-pill dark" }} />
          : <Link href={c.href} className={`of-pill${c.act.dark ? " dark" : ""}`}>{c.act.start ? "Open run" : c.act.label}</Link>}
      </div>
      {asking && <AskBox c={c} />}
    </article>
  );
}

function AskBox({ c }: { c: FeedCard }) {
  const [text, setText] = useState("");
  const [busy, start] = useTransition();
  const [said, setSaid] = useState<{ q: string; a: string | null; err: string | null } | null>(null);
  const send = (q: string) => {
    const t = q.trim();
    if (!t || busy) return;
    setSaid({ q: t, a: null, err: null });
    start(async () => {
      let r: Awaited<ReturnType<typeof askJobRun>>;
      try { r = await askJobRun(c.jobId, c.runId, t); } catch (e) { r = { ok: false, text: e instanceof Error ? e.message : "Something went wrong." }; }
      setSaid({ q: t, a: r.ok ? r.answer ?? null : null, err: r.ok ? null : r.text ?? "Something went wrong." });
      if (r.ok) setText("");
    });
  };
  return (
    <div className="of-ask">
      {said && <span className="of-you">{said.q}</span>}
      {said && busy && <span className="of-small" role="status">Reading this run…</span>}
      {said?.a && <div className="of-ans"><span className="of-small">Answer · the model’s words, from this run’s record</span><p>{said.a}</p><Link href={`${c.href}#rf-compose`} className="of-small">See it on the run</Link></div>}
      {said?.err && <p className="of-err" role="alert">{said.err}</p>}
      {!said && (c.sugg?.length ?? 0) > 0 && <div className="of-sugs">{c.sugg!.map((q) => <button key={q} type="button" className="of-fc sug" disabled={busy} onClick={() => send(q)}>{q}</button>)}</div>}
      <form className="of-askrow" onSubmit={(e) => { e.preventDefault(); send(text); }}>
        <label htmlFor={`of-q-${c.runId}`} className="rf-sr">Ask about this run</label>
        <input id={`of-q-${c.runId}`} value={text} maxLength={300} disabled={busy} placeholder="Ask about this run" onChange={(e) => setText(e.target.value)} />
        <button type="submit" disabled={busy || !text.trim()} aria-label="Ask"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" aria-hidden="true"><path d="M12 19V5M5 12l7-7 7 7" /></svg></button>
      </form>
    </div>
  );
}

function Week({ w }: { w: FeedWeek }) {
  const parts = w.ai.parts, all = parts.ai + parts.check + parts.you;
  return (
    <div className="of-weekbox">
      <h2>How the jobs did this week</h2>
      <div className="of-wk">
        <div className="of-wrow">
          <div className="of-grow"><span>{w.runs} {w.runs === 1 ? "run" : "runs"}, {w.finished} finished</span><span className="of-small">{w.waiting} wait on you · {w.stopped} stopped</span></div>
          <div className="of-marks" aria-hidden="true">{w.marks.slice(-20).map((m, i) => <i key={i} className={`s-${m}`} />)}</div>
        </div>
        <div className="of-wrow col">
          <span>{w.ai.done} of {w.ai.of} steps done by AI</span>
          {all > 0 && <SplitBar parts={[{ value: parts.ai, fill: "var(--ov-ai)" }, { value: parts.check, fill: "var(--ov-check)" }, { value: parts.you, fill: "var(--ov-you)" }]} height={8} label={`AI does ${parts.ai}, AI drafts and you check ${parts.check}, you or code ${parts.you}`} className="of-share" cut={3} />}
          {w.ai.line && <span className="of-small">{w.ai.line}</span>}
        </div>
        <div className="of-wrow">
          <div className="of-grow"><span>{w.spend.total} spent on AI</span>{w.spend.each && <span className="of-small">{w.spend.each}</span>}</div>
        </div>
      </div>
    </div>
  );
}
