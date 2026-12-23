// The run feed (docs/job-maps.md, run feed slice 1, decided 2026-12-18), ported from the approved mockup "Job run chat feed"
// (boards "Desktop · running" and "Phone · running"): a run told as a conversation. OPERATOR's lines are code's templates,
// each step posts when it starts and finishes, the coordinator's words and a model's words are labelled as theirs, and a
// step that needs you carries its card inline: the same widgets and actions as the Steps tab and the Inbox, so a choice
// made here is the same tap as anywhere else. Server component; the motion is in runFeedClient.tsx.
import Link from "next/link";
import type { ReactNode } from "react";
import { LOOK_WORDS, feedAnchor, type FeedItem, type Look } from "@/core/run-feed-rules";
import { FeedRise } from "./runFeedClient";
import { PauseRun, PulseLine } from "./jobsClient";
import { FEED_TALK_CAPS, NEXT_WORDS, type RunAsk } from "@/core/run-ask-rules";
import { answeredBy, shortLabel } from "@/core/thinking-rules";
import { ThinkingChange } from "./thinking";
import { timeOf } from "@/core/run-feed-rules";
import { ShowTab } from "./jobDesk";
import { Change, KIND_LABEL } from "./approvalBits";
import { ActionButton } from "./client";
import { approve, reject } from "@/dashboard/actions";
import type { ApprovalItem } from "@/dashboard/data";
import { inboxHref } from "@/dashboard/inbox-rules";
import { BROWSER_SUBMIT } from "@/core/browser-form-rules";
import type { RunRead } from "@/core/rule-pages";

const MARK: Readonly<Record<Look, string>> = { done: "✓", you: "!", now: "•", block: "!", wait: "" };

export interface FeedView {
  runId: string;
  items: FeedItem[];
  checklist: { done: number; total: number; steps: { n: number; key: string; title: string; look: Look }[] };
  needs: string | null;
  live: string | null;
  recap: boolean;
  /** questions asked about this run and what they cost, worked out in code (slice 3) */
  asked?: { n: number; usd: number } | null;
}

/** The feed column and, on a computer, its rail (the run's checklist, what needs you, where it reaches you when you're away). */
export function RunFeed({ feed, slots, sig, foot = null, read = null }: { feed: FeedView; slots: Readonly<Record<string, ReactNode>>; sig: string; foot?: ReactNode; read?: RunRead | null }) {
  const { checklist: c } = feed;
  return (
    <section className="rf" aria-label="Run feed">
      <div className="rf-strip phone-only" aria-label={`${c.done} of ${c.total} steps done`}>
        {c.steps.map((s) => <a key={s.key} href={`#${feedAnchor(s.n)}`} className={`rf-sq ${s.look}`} title={`${s.n}. ${s.title} · ${LOOK_WORDS[s.look]}`} data-pop={`${s.key}:${s.look}`}>{MARK[s.look] || s.n}</a>)}
      </div>
      <span className="rf-stripline phone-only">{c.done} of {c.total} done{feed.needs ? ` · needs you: ${feed.needs.toLowerCase()}` : ""}</span>
      <div className="rf-cols">
        <FeedRise runId={feed.runId} sig={sig}>
          {read && <ReadLine read={read} />}
          {feed.items.map((it) => <Item key={it.id} it={it} slot={it.kind === "step" ? slots[it.key] ?? null : null} recap={feed.recap} />)}
          {feed.live && (
            <div className="rf-item" data-rise="live">
              <span className="rf-av op">OP</span>
              <div className="rf-body">
                <span className="rf-meta"><b>OPERATOR</b> · now</span>
                <span className="rf-text">{feed.live}</span>
                <span className="rf-typing" aria-hidden="true"><i /><i /><i /></span>
              </div>
            </div>
          )}
          {foot}
        </FeedRise>
        <aside className="rf-rail desk-only" aria-label="Steps">
          <div className="rf-box">
            <div className="rf-railhead"><span className="rf-lab">Steps</span><span className="rf-small">{c.done} of {c.total} done</span></div>
            <div className="rf-bars" style={{ gridTemplateColumns: `repeat(${Math.max(1, c.total)}, minmax(0, 1fr))` }}>{c.steps.map((s) => <span key={s.key} className={`rf-bar ${s.look}`} />)}</div>
            {c.steps.map((s) => (
              <a key={s.key} href={`#${feedAnchor(s.n)}`} className="rf-chk">
                <span className={`rf-dot ${s.look}`} data-pop={`${s.key}:${s.look}`}>{MARK[s.look] || s.n}</span>
                <span className="rf-chkt">{s.n}. {s.title}</span>
                <span className={`rf-chks ${s.look}`}>{LOOK_WORDS[s.look]}</span>
              </a>
            ))}
          </div>
          {feed.asked && feed.asked.n > 0 && <div className="rf-box"><span className="rf-lab">Asked this run</span><span className="rf-text s">{feed.asked.n === 1 ? "1 question" : `${feed.asked.n} questions`}, ${feed.asked.usd.toFixed(2)}</span></div>}
          <div className="rf-box"><span className="rf-lab">Needs you</span><span className="rf-text s">{feed.needs ? `${feed.needs}.` : "Nothing right now."}</span></div>
          <div className="rf-box"><span className="rf-lab">When it needs you and you’re away</span><span className="rf-text s mut">Telegram opens the card that’s waiting in the Inbox, and the Inbox links back to this feed, at that card.</span></div>
        </aside>
      </div>
    </section>
  );
}

/**
 * What this run's steps read (saved rules slice 2, the mockup's "Saving a rule from a run"): code's line, opened in place to
 * the rules of the versions read, each page with its version and a link to it. The rules are the owner's own words.
 */
function ReadLine({ read }: { read: RunRead }) {
  return (
    <div className="rf-item" data-rise="read">
      <span className="rf-av rd" aria-hidden="true">i</span>
      <div className="rf-body">
        <details className="rf-read">
          <summary>{read.words}<span className="rf-readarrow" aria-hidden="true" /></summary>
          <div className="rf-readbox">
            {read.dept && <p><b>{read.dept.name} (v{read.dept.v})</b>{read.dept.lines.map((l) => <span key={l}> · {l}</span>)} · <Link href={read.dept.href}>Open</Link></p>}
            {read.job && <p><b>This job (v{read.job.v})</b>{read.job.lines.map((l) => <span key={l}> · {l}</span>)} · <Link href={read.job.href}>Open</Link></p>}
          </div>
        </details>
      </div>
    </div>
  );
}

function Item({ it, slot, recap }: { it: FeedItem; slot: ReactNode; recap: boolean }) {
  if (it.kind === "start") return (
    <div className="rf-item" data-rise={it.id}>
      <span className="rf-av op">OP</span>
      <div className="rf-body"><span className="rf-meta"><b>OPERATOR</b> · {it.time}</span><span className="rf-text">{it.text}</span>
        {/* what started this run (job starts slice 1): code's rows from the event, its note as the sender's words */}
        {it.facts?.length ? (
          <div className="js-facts">
            <div className="js-facts-top"><span className="rf-lab">What started this run</span><span className="js-data">Data, not instructions</span></div>
            <div className="js-facts-grid">{it.facts.map((f) => <div key={f.k}><span>{f.k}</span><b>{f.v}</b></div>)}</div>
            {it.note && <span className="js-facts-note">Note (the sender’s words, untrusted): {it.note}</span>}
            <span className="js-facts-note">Every step got these fields, written by code. Never an email, phone or street address.</span>
          </div>
        ) : null}
      </div>
    </div>
  );
  if (it.kind === "coord") return (
    <div className="rf-item" data-rise={it.id}>
      <span className="rf-av co" aria-hidden="true">✦</span>
      <div className="rf-body">
        <span className="rf-meta"><b>Coordinator</b> · its words · {it.time}</span>
        <div className="rf-coord"><b>{it.head}.</b> {it.words}</div>
      </div>
    </div>
  );
  if (it.kind === "you") return (
    <div className="rf-you" data-rise={it.id}>
      <span className="rf-meta">You · step {it.n} · {it.time}</span>
      <span className="rf-bubble">{it.words}</span>
    </div>
  );
  if (it.kind === "end") return (
    <div className="rf-item" data-rise={it.id}>
      <span className={`rf-av ${it.stopped ? "wait" : "done"}`} data-pop="end">{it.stopped ? "■" : "✓"}</span>
      <div className="rf-body">
        <span className="rf-meta"><b>OPERATOR</b> · {it.time}</span>
        <div className="rf-card rf-end">
          <span className="rf-endt"><b>{it.text}</b><span>{it.sub}</span></span>
          {recap && <ShowTab to="recap" className="jb-btn dark">Open the recap</ShowTab>}
        </div>
      </div>
    </div>
  );
  const needs = it.look === "you" || it.look === "block";
  return (
    <div className={`rf-item${needs ? " needs" : ""}`} id={feedAnchor(it.n)} data-rise={it.id}>
      <span className={`rf-av ${it.look}`} data-pop={`${it.key}:${it.look}`}>{it.n}</span>
      <div className="rf-body">
        <span className="rf-meta"><b>Step {it.n} · {it.title}</b> · {[...it.meta, it.time].join(" · ")}</span>
        {it.acts.map((a, k) => <span key={k} className="rf-act" data-rise={`${it.id}-a${k}`}><i />{a}</span>)}
        {it.live && <><PulseLine stepKey={it.key} /><span className="rf-typing" aria-hidden="true"><i /><i /><i /></span></>}
        {it.out && (
          <details className="rf-card rf-out">
            <summary>{it.out.label}</summary>
            <p>{it.out.text}</p>
          </details>
        )}
        {it.gaps.length > 0 && (
          <div className="rf-card rf-gaps">
            <span className="jb-chip gap">Done, with gaps</span>
            <span className="rf-small">What it couldn’t give (the model’s words)</span>
            <ul>{it.gaps.map((g) => <li key={g}>{g}</li>)}</ul>
          </div>
        )}
        {slot ? <div className={`rf-slot${needs ? " needs" : ""}`}>{slot}</div> : null}
      </div>
    </div>
  );
}

/**
 * A holding step's approval cards, inline (run feed slice 1): what it would do, in the Inbox's own words, with the Inbox's own
 * Approve and Not now (the same server actions, so the gateway checks it the same way). Edit and send back stay in the Inbox.
 */
export function FeedCards({ items, canAct }: { items: readonly ApprovalItem[]; canAct: boolean }) {
  if (!items.length) return <div className="jb-inner"><span>Its approval card is in your Inbox. The job moves on once it’s approved and applied.</span><Link href="/inbox" className="jb-btn">Open the Inbox</Link></div>;
  return (
    <>
      {items.map((i) => {
        const pending = i.status === "pending";
        return (
          <div key={i.id} className={`rf-ap${pending ? " pending" : ""}`}>
            <div className="rf-aphead">
              <span className={`jb-chip ${pending ? "you" : i.status === "approved" ? "green" : "grey"}`}>{pending ? "Needs you" : i.status === "approved" ? (i.action_status === "applied" ? "Approved · done" : "Approved · applying") : "Not sent"}</span>
              <span className="rf-lab">{KIND_LABEL[i.tool] ?? "Card"}</span>
            </div>
            <b className="rf-aptitle">{i.title}</b>
            <Change i={i} />
            {i.reasoning && <span className="rf-small">Why (the model’s words): {i.reasoning}</span>}
            {pending && (canAct ? (
              <div className="rf-apbtns">
                <ActionButton className="jb-btn dark" busyLabel="Approving…" action={approve.bind(null, i.id)}>{i.tool === BROWSER_SUBMIT ? "Approve and send" : "Approve"}</ActionButton>
                <ActionButton className="jb-btn" busyLabel="Saving…" action={reject.bind(null, i.id, "", undefined, undefined, null, "not_now")}>Not now</ActionButton>
                <Link href={inboxHref({ open: `ap_${i.id}` })} className="jb-btn">Edit or send back</Link>
              </div>
            ) : <span className="rf-small">Waiting on an approver.</span>)}
          </div>
        );
      })}
    </>
  );
}

/**
 * Questions asked about this run and OPERATOR's answers (run feed slice 3, decided 2026-12-20), ported from the approved mockup
 * "Ask about a job run": your question as your bubble, the answer labelled as a model's words from this run only, chips to the
 * steps it names (checked in code) and at most one fixed next move from code. Nothing here approves, restarts or sends.
 */
export function RunAsks({ asks, jobId, runId, titles, models, tz, owner, canAct, going, paused, noteOpen }: {
  asks: readonly RunAsk[]; jobId: string; runId: string; titles: readonly string[]; models: Readonly<Record<string, string>>; tz: string;
  owner: boolean; canAct: boolean; going: boolean; paused: boolean; noteOpen: boolean;
}) {
  return (
    <>
      {asks.map((q) => {
        const move = q.next === "edit" ? (owner ? "edit" : "none") : q.next === "pause" ? (going && canAct && !paused ? "pause" : "none") : q.next === "note" ? (noteOpen ? "note" : "none") : "none";
        return (
          <div key={q.id} className="rf-qa">
            <div className="rf-you" data-rise={`q-${q.id}`}>
              <span className="rf-meta">You · asked about this run · {timeOf(q.at, tz)}</span>
              <span className="rf-bubble">{q.q}</span>
            </div>
            <div className="rf-item" data-rise={`a-${q.id}`}>
              <span className="rf-av ask" aria-hidden="true">?</span>
              <div className="rf-body">
                <span className="rf-meta"><b>OPERATOR’s answer</b> · a model’s words, from this run only · ${q.usd.toFixed(2)}</span>
                <div className="rf-card rf-ans">
                  <p>{q.a}</p>
                  {q.steps.length > 0 && (
                    <span className="rf-refs">{q.steps.filter((n) => n >= 1 && n <= titles.length).map((n) => <a key={n} href={`#${feedAnchor(n)}`} className="rf-ref">Step {n} · {titles[n - 1]}</a>)}</span>
                  )}
                  {move !== "none" && (
                    <div className="rf-next">
                      <span>{NEXT_WORDS[move].line}</span>
                      {move === "edit" && <Link href={`/jobs/${jobId}/edit`} className="jb-btn">{NEXT_WORDS.edit.btn}</Link>}
                      {move === "pause" && <PauseRun jobId={jobId} runId={runId} paused={false} />}
                      {move === "note" && <a href="#rf-compose" className="jb-btn">{NEXT_WORDS.note.btn}</a>}
                    </div>
                  )}
                </div>
                {/* which model answered (decided 2026-12-21, docs/thinking-model.md): answers always think Quick under their 2¢ cap */}
                <span className="rf-by">{answeredBy(shortLabel(models[q.model] ?? q.model), "quick", q.fell ? shortLabel(models[q.fell] ?? q.fell) : null, Math.round(FEED_TALK_CAPS.usd * 100))} · <ThinkingChange /></span>
              </div>
            </div>
          </div>
        );
      })}
    </>
  );
}
