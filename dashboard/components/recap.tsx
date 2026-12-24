import Link from "next/link";
import { TrendLine } from "@/dashboard/components/charts";
import { RunLines } from "@/dashboard/components/recapThumb";
import { CHANGE_WORDS, type Change, type Recap, type RecapBlock, type Tile } from "@/core/recap-rules";
import { ARTIFACT_WHO, artifactLink } from "@/core/claude-artifact-rules";

// A run's recap (docs/run-recaps.md, slice 1), ported from the approved mockup (boards Desktop and Phone): the headline and
// number tiles, then a block per step that left something to see, then the steps strip. Server-rendered, no client code;
// every number and count was worked out in code (core/recap-rules.ts). Step words and card text are the agent's words.
const TONE: Readonly<Record<NonNullable<Tile["tone"]>, string>> = { good: "good", bad: "bad", muted: "" };
const STATUS_CHIP: Readonly<Record<Change["status"], string>> = { applied: "green", waiting: "you", rejected: "grey", failed: "red", preview: "blue", other: "grey" };
const KIND_CHIP: Readonly<Record<string, string>> = { model: "blue", compare: "blue", picture: "blue", video: "blue", claude: "blue", action: "green", code: "grey", you: "you" };
const KIND_WORD: Readonly<Record<string, string>> = { model: "Model", compare: "Compare", picture: "Picture", video: "Video", claude: "Claude", action: "Tool", code: "Code", you: "You" };

export function RunRecap({ recap, practice, jobId }: { recap: Recap; practice: boolean; jobId: string }) {
  return (
    <section className="rc" aria-label="Recap">
      <div className="jb-glass rc-card rc-head">
        {recap.from && <span className="rc-from">From step {recap.from.n} · {recap.from.title}{practice ? " · practice run" : ""}</span>}
        {recap.summary && <span className="rc-from">Run summary · written by AI from this run&apos;s steps</span>}
        <p className="rc-line">{recap.headline}</p>
        {recap.summary && <div className="of rc-sum"><RunLines lines={recap.summary} /></div>}
        <div className="rc-tiles">
          {recap.tiles.map((t, i) => (
            <div key={i} className="rc-tile">
              <span className="rc-tl">{t.label}</span>
              <span className="rc-tv">{t.value}</span>
              {t.sub && <span className={`rc-ts ${t.tone ? TONE[t.tone] : ""}`}>{t.sub}</span>}
            </div>
          ))}
        </div>
      </div>
      {recap.blocks.map((b) => <Block key={b.id} b={b} />)}
      <div className="jb-glass rc-card">
        <div className="rc-shead"><span className="rc-lab">Steps · time and cost</span><a href={`/jobs/${jobId}#steps`} className="rc-link">Open the map</a></div>
        <ol className="rc-strip">
          {recap.strip.map((s) => (
            <li key={s.key} className={`rc-step ${s.state === "done" ? KIND_CHIP[s.kind] ?? "grey" : s.state === "yours" || s.state === "holding" ? "now" : s.state === "blocked" ? "block" : "todo"}`}>
              <span className="rc-sn">{s.n} · {KIND_WORD[s.kind] ?? s.kind}</span>
              <span className="rc-st">{s.title}</span>
              <span className="rc-sm">{s.line}</span>
            </li>
          ))}
        </ol>
      </div>
    </section>
  );
}

function Block({ b }: { b: RecapBlock }) {
  if (b.kind === "gallery") {
    return (
      <div className="jb-glass rc-card">
        <p className="rc-lab">{b.files.some((f) => f.kind === "video") ? "Clips" : "Pictures"} · step {b.n} {b.title} · {b.files.length} made{b.picked ? `, you picked ${b.picked}` : ""}</p>
        <div className="rc-gallery">
          {b.files.map((f) => (
            <figure key={f.id} className={`rc-pic${f.picked ? " picked" : ""}`}>
              {f.url ? (f.kind === "video"
                ? <video src={f.url} controls preload="metadata" playsInline aria-label={f.name} />
                : <a href={f.url} target="_blank" rel="noopener noreferrer">{/* eslint-disable-next-line @next/next/no-img-element -- a short signed link to a private picture, not a static asset */}
<img src={f.url} alt={f.name} loading="lazy" /></a>)
                : <span className="rc-gone">This file has expired</span>}
              {f.picked && <span className="rc-star">★ You picked</span>}
              <figcaption>{f.name}</figcaption>
            </figure>
          ))}
        </div>
      </div>
    );
  }
  if (b.kind === "compare") {
    return (
      <div className="jb-glass rc-card">
        <p className="rc-lab">Compare · step {b.n} {b.title}</p>
        <div className="rc-compare">
          {(["a", "b"] as const).map((side) => (
            <div key={side} className={`rc-draft${b.picked === side ? " picked" : ""}`}>
              <div className="rc-drow"><span className="rc-agent">{side.toUpperCase()} · {b[side].label}</span>{b.picked === side && <span className="jb-chip green">★ Picked</span>}</div>
              <p>{b[side].text}</p>
            </div>
          ))}
        </div>
        <p className="rc-note">The drafts are the models’ words.</p>
      </div>
    );
  }
  if (b.kind === "changes") {
    const parts = (Object.entries(b.counts) as [Change["status"], number][]).filter(([, n]) => n > 0).map(([k, n]) => `${n} ${CHANGE_WORDS[k].toLowerCase()}`);
    return (
      <div className="jb-glass rc-card">
        <p className="rc-lab">{b.practice ? "Previews" : "Changes"} · step {b.n} {b.title} · {parts.join(", ")}</p>
        {b.practice && <p className="rc-note">A practice run sends nothing: these are what the cards would have been.</p>}
        <div className="rc-changes">
          {b.items.map((c, i) => (
            <div key={i} className="rc-change">
              <div className="rc-drow"><b>{c.title}</b><span className={`jb-chip ${STATUS_CHIP[c.status]}`}>{CHANGE_WORDS[c.status]}</span></div>
              {c.fields.map((f, k) => f.before != null ? (
                <div key={k} className="rc-ba">
                  <div><span className="rc-bl">{f.label} · before</span><p className="rc-before">{f.before || "(empty)"}</p></div>
                  <div><span className="rc-bl after">{f.label} · after · agent’s words</span><p>{f.after}</p></div>
                </div>
              ) : (
                <div key={k} className="rc-kv"><span className="rc-bl">{f.label}</span><span>{f.after}</span></div>
              ))}
            </div>
          ))}
          {b.more > 0 && <p className="rc-note">And {b.more} more on the step.</p>}
        </div>
        {b.counts.waiting > 0 && <Link href="/inbox" className="jb-btn rc-go">Open the Inbox</Link>}
      </div>
    );
  }
  if (b.kind === "list") {
    return (
      <div className="jb-glass rc-card">
        <p className="rc-lab">{b.title} · step {b.n} · one per item</p>
        <ul className="rc-rows">{b.rows.map((r, i) => <li key={i}>{r}</li>)}</ul>
        {b.more > 0 && <p className="rc-note">And {b.more} more in the step’s words.</p>}
      </div>
    );
  }
  if (b.kind === "trend") {
    const first = b.points[0], last = b.points[b.points.length - 1];
    return (
      <div className="jb-glass rc-card">
        <div className="rc-shead"><span className="rc-lab">{b.label} · last {b.points.length} runs</span><span className="rc-note">copied from your tools by code</span></div>
        <TrendLine points={b.points} label={`${b.label} went from ${first.value} to ${last.value} over ${b.points.length} runs`} />
      </div>
    );
  }
  if (b.kind === "made") {
    // Claude task artifacts slice 2, to the approved mockup's Recap view: each artifact's title and line (the session's words)
    // and Open in Claude, a link code built from the kept claude.ai id. The Feed's chip opens the run here.
    return (
      <div className="jb-glass rc-card rc-made" id={`rc-${b.id.replace(":", "-")}`}>
        <p className="rc-lab">Made in Claude · step {b.n} {b.title}</p>
        <div className="rc-arts">
          {b.items.map((a) => (
            <div key={a.id} className="ca-card rc-art">
              <div className="ca-txt"><b className="ca-t">{a.title}</b>{a.note && <span className="ca-n">{a.note}</span>}</div>
              <a className="jb-btn dark ca-go" href={artifactLink(a)} target="_blank" rel="noopener noreferrer">Open in Claude</a>
            </div>
          ))}
        </div>
        <p className="rc-note">Titles and lines are the session’s words. {ARTIFACT_WHO}</p>
      </div>
    );
  }
  if (b.kind === "choices") {
    return (
      <div className="jb-glass rc-card">
        <p className="rc-lab">What you chose</p>
        <div className="rc-chips">{b.items.map((c) => <span key={c.n} className="jb-chip you rc-choice">Step {c.n} · {c.title} → {c.answer}</span>)}</div>
      </div>
    );
  }
  return (
    <details className="jb-glass rc-card rc-words">
      <summary>Read all of step {b.n}, {b.title} (the model’s words)</summary>
      <p>{b.text}</p>
    </details>
  );
}
