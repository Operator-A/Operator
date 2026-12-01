// The run's pull request on the run page (engineering isolation slice 3, docs/engineering.md): the one the
// Claude session named at finish_run, saved only when GitHub showed it came from this run's own branch. Its
// state (open, merged, closed) is read live from GitHub behind a skeleton, so the page doesn't wait on it.
import { Suspense } from "react";
import { branchFor, prUrl, type RunPr } from "@/core/code-work-rules";
import { githubPrHead } from "@/integrations/mcp";
import { Icon } from "./Icon";

const WORD = { open: "Open", merged: "Merged", closed: "Closed" } as const;

async function PrState({ pr }: { pr: RunPr }) {
  const head = await githubPrHead(pr.repo, pr.number);
  if ("problem" in head) return <span className="rp-st quiet" title={head.problem}>Can’t read</span>;
  return <span className={`rp-st ${head.state}`}>{WORD[head.state]}</span>;
}

export function RunPullRequest({ pr, agentId, runId }: { pr: RunPr; agentId: string; runId: string }) {
  return (
    <div className="rp">
      <div className="rp-h">
        <span className="rp-ic"><Icon name="git-pull-request" size={14} /></span>
        <a href={prUrl(pr)} target="_blank" rel="noreferrer">Pull request #{pr.number}</a>
        <span className="rp-repo">{pr.repo}</span>
        <Suspense fallback={<span className="rp-sk" aria-label="Reading GitHub" />}><PrState pr={pr} /></Suspense>
      </div>
      {pr.title && <div className="rp-t">{pr.title}</div>}
      <div className="rp-n">From <span className="gh-code">{branchFor(agentId, runId)}</span>, this run’s branch. Checked with GitHub when the session finished.</div>
    </div>
  );
}
