// The job library (docs/job-maps.md, jobs slice 4a, decided 2026-12-13): the New job page and one library job's page, per
// the approved mockup. Server components: what a job needs and its squares are worked out in code
// (core/job-library-rules.ts). Using a job opens it in the editor; only the owner's Save map grants anything. Slice 4b puts
// the describe box on top: a model drafts the steps from the owner's words (DescribeJob).
import Link from "next/link";
import { WHO_WORDS, WHO_ORDER, type Who } from "@/core/overview-rules";
import type { LibraryCard } from "@/core/job-library-rules";
import type { LibraryPage } from "@/dashboard/library";
import type { JobStep } from "@/core/jobmap-rules";
import { JOB_DRAFT_CAPS } from "@/core/job-draft-rules";
import { DescribeJob } from "./jobsClient";
import { sharedLine } from "@/core/job-catalog-rules";

const Squares = ({ who, big = false }: { who: readonly Who[]; big?: boolean }) => (
  <span className={`lb-sqs${big ? " big" : ""}`} role="img" aria-label={who.map((w, i) => `Step ${i + 1}: ${WHO_WORDS[w]}`).join(", ")}>
    {who.map((w, i) => <i key={i} className={`lb-sq w-${w}`} />)}
  </span>
);

const Needs = ({ c }: { c: LibraryCard }) => (
  <span className="jb-row wrap">
    {c.needs.map((n) => <span key={n.id} className={`jb-chip ${n.connected ? "green" : "grey"}`}>{n.connected ? `${n.name} ✓` : `Needs ${n.name}`}</span>)}
  </span>
);

export function NewJobHome({ groups, total, fitting, filter }: { groups: { name: string; cards: LibraryCard[] }[]; total: number; fitting: number; filter: "all" | "fits" }) {
  return (
    <div className="dp jb lb">
      <nav aria-label="Breadcrumb" className="jb-crumb"><Link href="/">Overview</Link> / New job</nav>
      <div className="jb-head"><div className="jb-title"><h1>New job</h1><p>Say what you do by hand and a model drafts the steps, or start from a ready-made job. Either way you check each step and save it yourself: nothing runs or gets a tool until you do.</p></div></div>
      <DescribeJob max={JOB_DRAFT_CAPS.words} usd={JOB_DRAFT_CAPS.usd} />
      <div className="lb-top">
        <span className="jb-lab">Or start from the library · {total} jobs</span>
        <span className="lb-legend" aria-hidden="true">{WHO_ORDER.map((w) => <span key={w}><i className={`lb-sq w-${w}`} /> {WHO_WORDS[w]}</span>)}</span>
      </div>
      <nav className="lb-tabs" aria-label="Library filter">
        <Link href="/jobs/new" className={`jb-btn${filter === "all" ? " on" : ""}`} aria-current={filter === "all" ? "page" : undefined}>All · {total}</Link>
        <Link href="/jobs/new?show=fits" className={`jb-btn${filter === "fits" ? " on" : ""}`} aria-current={filter === "fits" ? "page" : undefined}>Fits your tools · {fitting}</Link>
      </nav>
      {!groups.length && <p className="jb-sub">None fit the tools you’ve connected yet. Connect one on Connections, or pick from All.</p>}
      {groups.map((g) => (
        <section key={g.name} aria-label={g.name} className="lb-group">
          <span className="jb-lab">{g.name}</span>
          <div className="lb-grid">
            {g.cards.map((c) => (
              <Link key={c.id} href={`/jobs/library/${c.id}`} className="jb-glass lb-card">
                <b>{c.title}{c.shared && <span className="jb-chip blue lb-shared">Community</span>}</b>
                <span className="jb-sub">{c.blurb}</span>
                <Squares who={c.squares} />
                <Needs c={c} />
                {c.shared && <span className="lb-by">{c.shared}</span>}
              </Link>
            ))}
          </div>
        </section>
      ))}
      <p className="jb-sub">Library jobs are written for any shop. Community jobs are shared by other OPERATOR users and reviewed before they’re listed. Every tool step starts at Ask me.</p>
    </div>
  );
}

function stepLine(s: JobStep, labels: Record<string, string>, models: Record<string, string>): string {
  if (s.kind === "you") return s.ask === "pick" ? `You · pick: ${s.options.join(" or ")}` : s.ask === "done" ? "You · tick done" : "You";
  if (s.kind === "code") return "Code · a calculation over earlier steps";
  if (s.kind === "picture") return `A model makes ${s.count} ${s.count === 1 ? "picture" : "pictures"}`;
  if (s.kind === "video") return `A model makes a ${s.seconds}-second video`;
  if (s.kind === "compare") return `Two models write it, you pick · ${models[s.model] ?? s.model} and ${models[s.modelB] ?? s.modelB}`;
  if (s.kind === "claude") return "A Claude task";
  const reads = s.tools.map((t) => labels[t] ?? t);
  const bits = [s.kind === "action" ? `A model proposes: ${labels[s.action] ?? s.action} (Ask me)` : "A model", models[s.model] ?? s.model, reads.length ? `reads ${reads.join(", ")}` : ""];
  return bits.filter(Boolean).join(" · ");
}

export function LibraryJobView({ p, owner }: { p: LibraryPage; owner: boolean }) {
  const { job, map, card } = p;
  const who = card.squares;
  return (
    <div className="dp jb lb">
      <nav aria-label="Breadcrumb" className="jb-crumb"><Link href="/jobs/new">New job</Link> / Library</nav>
      <div className="jb-head"><div className="jb-title"><h1>{job.title}</h1><p>{job.why}</p></div></div>
      <div className="tm-cols">
        <section className="tm-main jb-glass tm-box" aria-label="Steps">
          <span className="jb-lab">{map.steps.length} steps</span>
          <ol className="lb-steps">
            {map.steps.map((s, i) => (
              <li key={s.key}>
                <span className="lb-n">{i + 1}</span><i className={`lb-sq w-${who[i]}`} aria-hidden="true" />
                <span className="lb-st"><b>{s.title}</b><span className="jb-sub">{stepLine(s, p.labels, p.models)}</span></span>
                {s.kind === "you" && <span className="jb-chip you">Yours</span>}
              </li>
            ))}
          </ol>
          <span className="jb-sub">Numbers come from tools worked out in code, never from a model.</span>
        </section>
        <aside className="tm-side">
          <section className="jb-glass tm-box" aria-label="What it needs">
            <span className="jb-lab">What it needs</span>
            {card.needs.map((n) => (
              <span key={n.id} className="lb-need"><span>{n.name}</span>{n.connected ? <span className="jb-chip green">Connected</span> : <Link href={`/connections/${n.id}`} className="jb-chip grey">Connect</Link>}</span>
            ))}
            {!card.needs.length && <span className="jb-sub">Only what’s already in OPERATOR.</span>}
            <span className="jb-sub">Budget ${job.budgetUsd} a run (you can change it).</span>
          </section>
          <section className="jb-glass tm-box" aria-label="Make it yours">
            <span className="jb-lab">Make it yours</span>
            <span className="jb-sub">Opens in the editor as a new job. Change any step, then Save map. Saving is what gives each step its tools, as with any job.</span>
            {owner ? <Link href={`/jobs/new?from=${job.id}`} className="jb-btn dark">Use this job</Link> : <span className="jb-sub">The owner makes jobs.</span>}
            <span className="jb-sub">{p.from ? `${sharedLine(p.from)} · version ${job.version}` : `Built in · version ${job.version}`}</span>
            {p.from && <span className="jb-sub">A community job is words someone shared. Read each step before you save it.</span>}
          </section>
        </aside>
      </div>
    </div>
  );
}
