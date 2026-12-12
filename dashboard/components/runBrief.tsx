import Link from "next/link";
import type { Brief, NeedsYouRow } from "@/core/run-brief-rules";
import { askWords } from "@/core/run-brief-rules";
import { Summary } from "@/dashboard/components/ui";

/**
 * A run's brief at the top of the run page (docs/run-briefs.md, run summaries slice 1; ported from the approved mockup): the
 * one line, Needs you (built by code from the run's own rows), what it found, what's missing, next steps with Ask
 * {agent}, code's chips and numbers, and the write-up folded. Everything in the brief is the agent's words and data.
 * `askHref` turns a next step's words into the agent's department Ask page with them typed in; nothing sends until the
 * person sends it. `children` is what the run carries beside the brief (a pull request, a picture, an error, Dry run).
 */
export function RunBrief({ b, agent, needs, numbers, numbersWord, askHref, live, bySession = false, children }: {
  b: Brief & { laidOut: boolean }; agent: string; needs: NeedsYouRow[]; numbers: { name: string; value: number }[]; numbersWord: string;
  askHref: (say: string) => string; live?: React.ReactNode;
  /** An agent in Claude: the brief is its session's words (finish_run). */
  bySession?: boolean; children?: React.ReactNode;
}) {
  const youNext = b.next.filter((n) => n.for === "you"), agentNext = b.next.filter((n) => n.for === "agent");
  const left = b.found.length > 0 || b.missing.length > 0;
  const right = b.next.length > 0;
  return (
    <section className="card rb" aria-labelledby="rb-line">
      <span className="rb-head">
        <span className="rb-k">WHAT HAPPENED</span>
        {live ?? <h2 id="rb-line" className="rb-line"><Summary text={b.line || "No summary."} /></h2>}
      </span>

      {needs.length > 0 && (
        <div className="rb-needs">
          <span className="rb-nk">NEEDS YOU</span>
          {needs.map((n) => (
            <span key={n.key} className="rb-nrow">
              <span className="rb-nw"><b>{n.strong}</b>{n.words ? ` ${n.words}` : ""}{n.why && <span className="rb-why">“{n.why}” <i>({agent}’s words)</i></span>}</span>
              <Link className={`rb-btn${n.dark ? " dark" : ""}`} href={n.href}>{n.label}</Link>
            </span>
          ))}
        </div>
      )}

      {(left || right) && (
        <div className="rb-cols">
          {left && (
            <div className="rb-col">
              {b.found.length > 0 && <>
                <span className="rb-sk">WHAT IT FOUND</span>
                {b.found.map((x, i) => <span key={i} className="rb-li"><span aria-hidden="true">•</span><span><Summary text={x} /></span></span>)}
              </>}
              {b.missing.length > 0 && <>
                <span className="rb-sk">WHAT’S MISSING</span>
                <span className="rb-miss">{b.missing.map((x, i) => <span key={i}>{x}</span>)}</span>
              </>}
            </div>
          )}
          {right && (
            <div className="rb-col rb-next">
              <span className="rb-sk">NEXT STEPS</span>
              {youNext.map((n, i) => (
                <span key={`y${i}`} className="rb-step">
                  <span className="rb-st"><span className="rb-for you">FOR YOU</span><span>{n.text}</span></span>
                  <Link className="rb-btn" href={askHref(askWords(agent, n.text))}>Ask {agent}</Link>
                </span>
              ))}
              {agentNext.map((n, i) => (
                <span key={`a${i}`} className="rb-step">
                  <span className="rb-st"><span className="rb-for">{agent.toUpperCase()}’S NEXT RUN</span><span>{n.text}</span></span>
                </span>
              ))}
            </div>
          )}
        </div>
      )}

      {(b.chips.length > 0 || numbers.length > 0) && (
        <span className="rb-chips">
          {b.chips.map((c, i) => <span key={i} className="rb-chip">{c}</span>)}
          {numbers.length > 0 && <span className="rb-nl">{numbersWord}:</span>}
          {numbers.map((n) => <span key={n.name} className="rb-num">{n.name} <b>{n.value.toLocaleString("en-US")}</b></span>)}
        </span>
      )}

      {children}

      {b.writeUp && (
        <details className="rb-fold">
          <summary><span>Full write-up</span><span className="rb-sh" /></summary>
          <span className="rb-wu"><Summary text={b.writeUp} /></span>
          <span className="rb-own">{agent}’s words{bySession ? ", written by its Claude session" : ""}{b.laidOut ? `, laid out by code from ${bySession ? "its result" : "an older summary"}` : ""}. Numbers only as its tools gave them.</span>
        </details>
      )}
    </section>
  );
}
