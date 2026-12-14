// Pieces of the Connections pages (app/(room)/connections): a connection's icon, an agent chip, and GitHub's repos
// setting (on GitHub's Sign-ins tab, in the shared shell since connections at a glance slice 3). Server components:
// their buttons are the shared client ActionButton.
import Link from "next/link";
import type { CrewFloor } from "@/dashboard/data";
import { connMark, type Connection } from "@/dashboard/connections";
import { Mark } from "@/dashboard/components/mark";
import { Icon } from "@/dashboard/components/Icon";
import { Avatar } from "@/dashboard/components/ui";
import { ActionButton } from "@/dashboard/components/client";
import { githubSetRepo } from "@/dashboard/connectionActions";
import { MAX_REPOS } from "@/core/github-rules";
import type { GitHubView } from "@/integrations/mcp";
import { agentHref } from "@/dashboard/agent-href";

/** A connection's icon on Connections: its product mark (40 px tile), or the line-icon tile for one with no product. */
export function ConnIcon({ c }: { c: Connection }) {
  const m = connMark(c);
  if (m) return <Mark m={m} size="l" />;
  return <span style={{ width: 40, height: 40, borderRadius: 12, background: "var(--soft)", display: "grid", placeItems: "center", flex: "none" }}><Icon name={c.icon ?? "plug"} size={18} /></span>;
}

/** An agent's chip, linking to its sheet. */
export function Who({ id, f }: { id: string; f: CrewFloor }) {
  const a = f.byId[id];
  const name = a?.name ?? id;
  return (
    <Link href={agentHref(id)} className="row" title={name} style={{ gap: 6, fontSize: 12, fontWeight: 600, color: "var(--ink)", textDecoration: "none", padding: "3px 10px 3px 3px", borderRadius: 999, background: "var(--soft)" }}>
      {a ? <Avatar a={a} size={22} /> : <span className="av" style={{ width: 22, height: 22, fontSize: 11 }}>{name.slice(0, 1)}</span>}
      {name}
    </Link>
  );
}

/** A route handler that sends the owner to GitHub, so a plain link (not a prefetched page link). */
export const GITHUB_CONNECT = "/connections/github/connect";
const GITHUB_PROTECT = "https://docs.github.com/en/repositories/configuring-branches-and-merges-in-your-repository/managing-protected-branches/managing-a-branch-protection-rule";
const CHECKS_WORD = { passing: "checks passing", failing: "checks failing", pending: "checks running", none: "no checks" } as const;

/**
 * GitHub's setting on its Sign-ins tab (engineering isolation slice 1; in the shared shell since connections at a glance
 * slice 3): the repos agents may read (turned on here, at most five), Change repos on GitHub, and the branch protection line.
 */
export function GitHubRepos({ g, change }: { g: GitHubView | null; change: string | null }) {
  const reading = g?.reading ?? [];
  const on = new Set(reading.map((r) => r.repo.toLowerCase()));
  const offered = (g?.reachable ?? []).filter((r) => !on.has(r.name.toLowerCase()));
  const full = reading.length >= MAX_REPOS;
  return (
    <>
      {g?.problem && <span className="soft-box">Couldn’t read GitHub just now: {g.problem}</span>}
      {!g && <span className="soft-box">Couldn’t read GitHub just now.</span>}
      {reading.map((r) => (
        <span key={r.repo} className="si-item">
          <span className="si-it"><b>{r.repo}</b><small>{r.problem ? `Couldn’t read it: ${r.problem}` : r.branch ? `Default branch ${r.branch} · ${r.openPrs === 100 ? "100 or more" : r.openPrs} open pull request${r.openPrs === 1 ? "" : "s"}${r.checks ? ` · ${CHECKS_WORD[r.checks]}` : ""}` : "Reading"}</small></span>
          <span className="pill sm" style={{ background: "var(--mint-soft)", color: "var(--mint-ink)" }}>Reading</span>
          <ActionButton className="btn outline sm" action={githubSetRepo.bind(null, r.repo, false)}>Turn off</ActionButton>
        </span>
      ))}
      {offered.map((r) => (
        <span key={r.name} className="si-item">
          <span className="si-it"><b>{r.name}</b><small>Shared with the app, not read</small></span>
          <ActionButton className="btn outline sm" action={githubSetRepo.bind(null, r.name, true)} disabled={full} title={full ? `At most ${MAX_REPOS} repos can be read. Turn one off first.` : undefined}>Read this repo</ActionButton>
        </span>
      ))}
      <span className="si-row2">{change && <a className="btn outline sm" href={change} target="_blank" rel="noreferrer">Change repos on GitHub</a>}<span>Don’t see one? Add it to the app on GitHub, then turn it on here.</span></span>
      <span className="si-row2"><Icon name="lock" size={16} style={{ flex: "none" }} /><span>Turn on branch protection for each repo’s default branch, so nothing OPERATOR’s work opens merges without your review.</span><a className="btn outline sm" href={GITHUB_PROTECT} target="_blank" rel="noreferrer">How to</a></span>
    </>
  );
}
