import { zoneLabel } from "@/core/time";
import Link from "next/link";
import { askedIn } from "@/core/avery-chat";
import { handoffsOfRun } from "@/core/handoffs";
import { STATE_WORDS, type HandoffState } from "@/core/handoff-rules";
import { notFound } from "next/navigation";
import { costUsd, MODELS } from "@/integrations/anthropic";
import { MODEL_LIST } from "@/integrations/models";
import { dryRun, react } from "@/dashboard/actions";
import { getBrowserSteps, getChainRuns, getFloor, getRun, requireSession, getRunImage, getRunBrief, getRunReactions, leadItemsOfRun } from "@/dashboard/data";
import { BrowserSteps } from "@/dashboard/components/browserSteps";
import { RateRow } from "@/dashboard/components/rateRow";
import { agentDepartment } from "@/core/org";
import { ratedOf } from "@/core/learning-rules";
import { atLeast } from "@/core/roles";
import { dur, m4, num, utcStr, when } from "@/dashboard/format";
import { inClaude, runLook } from "@/dashboard/status";
import { ClaudeLive } from "@/dashboard/components/claudeLive";
import { RunPullRequest } from "@/dashboard/components/runPr";
import { readRunPr } from "@/core/code-work-rules";
import { DryRun } from "@/dashboard/components/client";
import { Icon } from "@/dashboard/components/Icon";
import { AgentMap } from "@/dashboard/components/AgentMap";
import { mapOf, mapRunOf } from "@/dashboard/agentMap";
import { builderMenu, customMenuFor, mapFor, mapSteps } from "@/dashboard/builder";
import { Avatar } from "@/dashboard/components/ui";
import { RunBrief } from "@/dashboard/components/runBrief";
import { SESSION_TAG, briefOf, needsYou } from "@/core/run-brief-rules";
import { readNeeds } from "@/core/need-rules";
import { deptOf } from "@/core/org-rules";
import { askHref } from "@/dashboard/dept-rules";
import { companyAskHref } from "@/dashboard/company-rules";
import { TOOLS as CATALOG } from "@/core/tools/catalog";
import { RunView } from "@/dashboard/components/runView";
import { SplitBar } from "@/dashboard/components/charts";
import { splitRows } from "@/core/chart-rules";

export default async function Replay({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  // the run and the floor together (card 302, docs/speed.md); getRun checks the login too
  const [run, f, me] = await Promise.all([getRun(id), getFloor(), requireSession()]);
  if (!run) notFound();
  const a = f.byId[run.agent_id];
  if (!a) notFound();
  const others = f.runs.filter((r) => r.agent_id === a.id && r.status !== "skipped" && r.id !== run.id).slice(0, 6);
  const has = (tool: string) => (f.grants[a.id] ?? []).includes(tool);
  const reactable = run.status === "ok" || run.status === "failed";
  // only an approver rates (react refuses anyone else); a viewer sees the rating, not the buttons
  const canRate = atLeast(me.role, "approver");
  const [items, mf, steps, said, deptName, custom, chain, asked, picture, rb, hand, browsed] = await Promise.all([
    has("report_leads") ? leadItemsOfRun(run.id) : null, mapFor(a.id), mapSteps(run.id),
    reactable ? getRunReactions(run.id) : Promise.resolve({} as Awaited<ReturnType<typeof getRunReactions>>), reactable ? agentDepartment(a.id).then((x) => x?.dept.name ?? null, () => null) : null,
    customMenuFor(), run.trigger === "chain" ? getChainRuns(run.id, f.tz) : null, run.trigger === "chat" ? askedIn(run.id).catch(() => null) : null,
    // a Make an image step's picture (chains slice 4), through a short signed link
    run.trigger === "chain" ? getRunImage(run.id) : null,
    // the brief and its Needs you counts (docs/run-briefs.md, run summaries slice 1), in the same round
    getRunBrief(run.id).catch(() => ({ brief: null, version: null, numbers: [], needs: null, cards: 0, questions: 0, lessons: 0 })),
    // hand-offs (docs/handoffs.md, slice 2): who asked this run, and who it handed work to
    handoffsOfRun(run.id).catch(() => ({ askedBy: null, handedTo: [] })),
    // the browser (docs/browser.md): what it did, step by step, with screenshots; null when it wasn't used
    getBrowserSteps(run.id).catch(() => null),
  ]);
  const runPr = readRunPr(run.claude_pr);
  const fromSession = run.summary?.startsWith(SESSION_TAG) ?? false;
  const numbers = rb.numbers;
  // the brief: the saved one, else the summary laid out by code (an older run); the spec version is a number on the run
  const laid = briefOf(rb.brief, run.summary);
  const brief = { ...laid, line: laid.line || (run.status === "running" ? "Working now…" : "No summary.") };
  const version = rb.version ?? brief.version;
  const needs = needsYou({
    agentId: a.id, agent: a.name, owner: me.role === "owner", cards: rb.cards, questions: rb.questions, lessons: rb.lessons,
    needs: readNeeds(rb.needs).map((n) => ({ tool: n.tool, label: CATALOG[n.tool]?.label ?? n.tool.replace(/_/g, " "), why: n.why })),
  });
  // Ask {agent}: the department's Ask page (its head hands the work down), or the chief of staff's; the words are typed in
  const dept = f.chart ? deptOf(f.chart, a.id) : null;
  const askFor = (say: string) => (dept ? askHref(dept.id, "overview", say) : companyAskHref("overview", say));
  const leads = items ? items.length : null;
  const map = mf && mapOf({ agentId: a.id, spec: mf.spec, menu: builderMenu(f.crew, f.health, custom), schedule: null, chain: null, usedBy: mf.usedBy, run: mapRunOf(run, steps, f.tz) });
  // a run in Claude shows as running until its session posts a result (2026-11-27)
  const live = inClaude(run, f.now);
  const look = runLook(run, f.now);

  // Where the money went, split in code with the same prices the agents bill with.
  // a version can pick another model, so use the priced model whose prices give this run's cost, the live version's first
  const usual = Object.values(MODELS).find((m) => f.agents[a.id]?.model?.startsWith(m));
  const fits = (m: string) => Math.abs(costUsd(m, run.tokens_in, run.tokens_out) - run.cost_usd) <= 0.0002;
  const model = usual && (fits(usual) || has("web_search")) ? usual : MODEL_LIST.find((m) => fits(m.id))?.id ?? usual;
  const inUsd = model ? costUsd(model, run.tokens_in, 0) : 0;
  const outUsd = model ? costUsd(model, 0, run.tokens_out) : 0;
  const rest = Math.max(0, Number((run.cost_usd - inUsd - outUsd).toFixed(4)));
  const money = [
    { label: "Input: prompt and pages read", amount: inUsd, sub: `${num(run.tokens_in)} tokens`, color: "var(--acc)" },
    { label: "Output", amount: outUsd, sub: `${num(run.tokens_out)} tokens`, color: "var(--mint)" },
    { label: has("web_search") ? "Web searches" : "Other", amount: rest, sub: has("web_search") ? `about ${Math.round(rest / 0.01)} at $0.01` : "", color: "var(--ink2)" },
  ];
  // each part's amount and share, in the order above (useful charts slice 3): a row per part, so nothing hides in a tooltip
  const moneyRows = splitRows(money.map((m, i) => ({ key: String(i), label: m.label, v: m.amount, fill: m.color })), { word: m4 });

  const title = run.status === "skipped" ? `Skipped · ${when(run.started_at, f.tz)}` : run.status === "failed" ? `Failed · ${when(run.started_at, f.tz)}` : `${run.trigger === "manual" ? "Manual" : run.trigger === "approval" ? "Approval" : run.trigger === "chain" ? "Chain" : run.trigger === "preview" ? "Try" : run.trigger === "chat" ? "Chat" : run.trigger === "interview" ? "Brand interview" : run.trigger === "handoff" ? "Hand-off" : run.trigger === "rollup" ? "Answer" : run.trigger === "answer" ? "Follow-up" : run.trigger === "project" ? "Project task" : "Scheduled"} run · ${when(run.started_at, f.tz)}`;
  const stats = [
    ["Started", `${when(run.started_at, f.tz)} ${zoneLabel(f.tz, run.started_at)}`, utcStr(run.started_at)],
    ["Duration", live ? "Still running in Claude" : run.claude_fired_at && run.claude_finished_at ? dur(run.claude_fired_at, run.claude_finished_at) : dur(run.started_at, run.ended_at), run.claude_fired_at ? "From the routine starting to the session’s result" : ""],
    ["Cost", m4(run.cost_usd), ""],
    ...(version ? [["Playbook", `v${version}`, "The version of the agent's playbook this run followed"]] : []),
    ["Tokens", `${num(run.tokens_in)} in · ${num(run.tokens_out)} out`, ""],
    ["Trigger", run.trigger === "cron" ? "Vercel Schedule" : run.trigger === "manual" ? "Someone pressed Run" : run.trigger === "approval" ? "An approver approved changes (gateway)" : run.trigger === "chain" ? `Chain${chain ? `: ${chain.name}` : ""}` : run.trigger === "preview" ? "A try from the builder: nothing sent or saved" : run.trigger === "chat" ? `The owner’s message in the chat${asked ? `: “${asked.slice(0, 200)}”` : ""}` : run.trigger === "interview" ? "A message on a brand interview page" : run.trigger === "handoff" ? `A hand-off from ${hand.askedBy?.name ?? "the agent above it"}` : run.trigger === "rollup" ? "Its team’s work came back" : run.trigger === "answer" ? "Its question to you was answered, or took its default" : run.trigger === "project" ? "A person started its task on a project" : run.trigger, ""],
  ];

  return (
    <>
      <div className="card dark" style={{ borderRadius: 24, padding: 24, gap: 20 }}>
        <div className="row wrap" style={{ gap: 14 }}>
          <Avatar a={a} size={48} />
          <div style={{ flex: 1, display: "flex", flexDirection: "column", gap: 2, minWidth: 240 }}>
            <span style={{ fontSize: 12.5, color: "#9A9AA3" }}>Run replay · {a.name}, {a.role}</span>
            <span style={{ fontSize: 22, fontWeight: 600, letterSpacing: "-.02em" }}>{title}</span>
          </div>
          <span className="pill" style={{ background: "#24242A" }}><span className={`dot${look.pulse ? " pulse" : ""}`} style={{ background: look.dot }} />{look.label}</span>
        </div>
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(150px, 1fr))", gap: 16 }}>
          {stats.map(([k, v, t]) => <div key={k} title={t || undefined} style={{ display: "flex", flexDirection: "column", gap: 4 }}><span style={{ fontSize: 12, color: "#8A8A93" }}>{k}</span><span style={{ fontSize: 16, fontWeight: 600 }}>{v}</span></div>)}
        </div>
        <div className="row" style={{ gap: 14 }}>
          <span title="Needs run transcripts" style={{ width: 44, height: 44, borderRadius: 999, background: "#2A2A30", display: "grid", placeItems: "center", flex: "none", opacity: 0.6 }}><Icon name="play" size={17} style={{ color: "#F4F4F6" }} /></span>
          <div style={{ position: "relative", flex: 1, height: 40 }}>
            <div style={{ position: "absolute", left: 0, right: 0, top: 17, height: 6, borderRadius: 999, background: "#2A2A30" }} />
            <div style={{ position: "absolute", left: 0, top: 17, height: 6, width: "100%", borderRadius: 999, background: "linear-gradient(90deg,#F5D35C,#F2884B)", opacity: run.status === "skipped" ? 0.2 : 1 }} />
          </div>
          <span style={{ fontSize: 12.5, color: "#B9B9C2", whiteSpace: "nowrap" }}>Steps need transcripts</span>
        </div>
      </div>

      <RunBrief b={brief} agent={a.name} needs={needs} numbers={numbers} numbersWord={fromSession ? "Numbers the Claude session gave" : "Numbers worked out in code"} askHref={askFor} bySession={fromSession}
        live={live && run.claude_fired_at ? <ClaudeLive runId={run.id} firedAt={run.claude_fired_at} url={run.claude_url ?? null} /> : undefined}>
        {runPr && <RunPullRequest pr={runPr} agentId={a.id} runId={run.id} />}
        {/* eslint-disable-next-line @next/next/no-img-element -- a short signed link to a private picture, not a static asset */}
        {picture && <a href={picture} target="_blank" rel="noreferrer"><img src={picture} alt="The picture this step made" style={{ width: "100%", maxWidth: 520, borderRadius: 14, border: "1px solid var(--bd)" }} /></a>}
        {run.error && <div style={{ padding: "12px 14px", borderRadius: 14, background: "var(--red-soft)", fontFamily: "ui-monospace, SFMono-Regular, Menlo, monospace", fontSize: 12.5, color: "var(--red-ink)", overflowWrap: "anywhere" }}>{run.error}</div>}
        <div className="row wrap" style={{ gap: 6 }}>
          {leads != null && <span className="pill sm" style={{ background: "var(--soft)", fontWeight: 500 }}>{leads} leads on the leads list</span>}
          <DryRun action={dryRun.bind(null, a.id)} />
        </div>
      </RunBrief>

      {reactable && (
        <div id="react" className="card" style={{ gap: 14, scrollMarginTop: 80 }}>
          <div className="rt-host"><span className="rt-q">How did {a.name} do?</span><RateRow name={a.name} deptName={deptName} rated={ratedOf(said[""])} save={canRate ? react.bind(null, a.id, run.id, null) : null} /></div>
          {items && items.length > 0 && (
            <div className="stack" style={{ gap: 0 }}>
              <span className="muted" style={{ fontSize: 11.5, fontWeight: 700, letterSpacing: ".05em", paddingBottom: 4 }}>EACH LEAD IT FOUND</span>
              {items.map((l) => (
                <div key={l.id} className="rule rt-host" style={{ padding: "12px 0" }}>
                  <div style={{ flex: "1 1 260px", display: "flex", flexDirection: "column", gap: 2, minWidth: 0 }}>
                    <span style={{ fontSize: 14, fontWeight: 600 }}>{l.business}</span>
                    <span className="muted" style={{ fontSize: 12.5, lineHeight: 1.4 }}>{[l.city, l.fit].filter(Boolean).join(" · ")}</span>
                  </div>
                  <RateRow name={a.name} deptName={deptName} rated={ratedOf(said[l.id])} save={canRate ? react.bind(null, a.id, run.id, l.id) : null} />
                </div>
              ))}
            </div>
          )}
        </div>
      )}
      {(hand.askedBy || hand.handedTo.length > 0) && (
        <div className="card" style={{ gap: 10 }}>
          <div className="card-h"><span className="card-t">Hand-offs</span><span className="muted" style={{ fontSize: 12 }}>Along the org chart, one level down</span></div>
          {hand.askedBy && (
            <div className="row wrap" style={{ gap: 8, fontSize: 13.5 }}>
              <span className="muted" style={{ width: 84 }}>Asked by</span>
              <b>{hand.askedBy.runId ? <Link href={`/runs/${hand.askedBy.runId}`}>{hand.askedBy.name}</Link> : hand.askedBy.name}</b>
              <span className="ink2" style={{ flex: 1, minWidth: 200 }}>{hand.askedBy.task}</span>
            </div>
          )}
          {hand.handedTo.map((h, i) => (
            <div key={i} className="row wrap rule" style={{ gap: 8, fontSize: 13.5, paddingTop: 8 }}>
              <span className="muted" style={{ width: 84 }}>{i === 0 ? "Handed to" : ""}</span>
              <b>{h.runId ? <Link href={`/runs/${h.runId}`}>{h.name}</Link> : h.name}</b>
              <span className="ink2" style={{ flex: 1, minWidth: 200 }}>{h.task}</span>
              <span className="muted">{STATE_WORDS[h.state as HandoffState] ?? h.state}</span>
            </div>
          ))}
        </div>
      )}
      {browsed && <BrowserSteps v={browsed} links={browsed.links} agent={a.name} />}
      {chain && <RunView name={chain.name} timeline={chain.timeline} images={chain.images} current={run.id} tz={f.tz} hue={(id) => f.byId[id]?.hue ?? null} />}

      {others.length > 0 && (
        <div className="row wrap" style={{ gap: 6 }}>
          <span className="sub" style={{ marginRight: 4 }}>Other runs</span>
          {others.map((o) => <Link key={o.id} href={`/runs/${o.id}`} className="btn ghost xs" style={{ height: 32, fontSize: 12.5 }}>{when(o.started_at, f.tz)}{o.status === "failed" ? " · failed" : ""}</Link>)}
        </div>
      )}

      {run.status !== "skipped" && model && (
        <div className="card" style={{ gap: 12 }}>
          <div className="card-h"><span className="card-t">Where the money went</span><span className="muted" style={{ fontSize: 12 }}>Computed in code</span><span style={{ fontSize: 15, fontWeight: 600 }}>{m4(run.cost_usd)}</span></div>
          <SplitBar className="run-money" height={16} cut={3} label={`Where the money went: ${moneyRows.rows.filter((m) => m.v > 0).map((m) => `${m.label} ${m.word}, ${m.pct}%`).join("; ")}`}
            parts={moneyRows.rows.map((m) => ({ value: m.v, fill: m.fill }))} />
          <div className="run-money-rows">
            {moneyRows.rows.map((m, i) => (
              <span key={m.key} className="run-money-row"><i style={{ background: m.fill }} /><span className="l">{m.label}{money[i].sub && <span className="muted"> · {money[i].sub}</span>}</span><b>{m.word}</b><span className="muted">{m.pct}%</span></span>
            ))}
          </div>
        </div>
      )}

      {run.status !== "skipped" && map && (
        <div className="card" style={{ padding: 16, gap: 10 }}>
          <span className="card-t" style={{ padding: "0 4px" }}>How this run went{steps.length ? "" : " · runs from before the engine log no steps, so only the brain shows the result"}</span>
          <AgentMap m={map} />
        </div>
      )}

    </>
  );
}
