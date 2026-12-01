"use client";
// Code work on the agent sheet (engineering isolation slice 2, docs/engineering.md), for an agent that runs in
// Claude: the repo it works in, from the repos turned on for GitHub, and how many pull requests it may have open
// at once. Approvers change it (setCodeWork checks again); everyone else sees it as text. These are instructions
// to the session: branch protection in GitHub is the real lock, and the sheet says so.
import type { MarkData } from "@/core/connection-marks";
import { Mark } from "./mark";
import Link from "next/link";
import { useEffect, useOptimistic, useRef, useState } from "react";
import type { CodeWorkView } from "@/dashboard/agentSheet";
import { MAX_OPEN_PRS, branchPrefix } from "@/core/code-work-rules";

const BRANCH = <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" aria-hidden="true"><circle cx="6" cy="6" r="2.5" /><circle cx="6" cy="18" r="2.5" /><circle cx="18" cy="8" r="2.5" /><path d="M6 8.5v7M18 10.5c0 4-6 3-11 5.5" /></svg>;
const LOCK = <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" aria-hidden="true"><rect x="5" y="11" width="14" height="10" rx="2" /><path d="M8 11V7a4 4 0 0 1 8 0v4" /></svg>;
const COUNTS = Array.from({ length: MAX_OPEN_PRS }, (_, i) => i + 1);

export function CodeWork({ agentId, code, canEdit, disabled, save, mark = null }: {
  /** GitHub's mark, from the server (connection icons slice 2). */
  mark?: MarkData | null;
  agentId: string; code: CodeWorkView; canEdit: boolean; disabled: boolean;
  /** Saves through the sheet's busy state and toast. */
  save: (repo: string | null, maxOpen: number) => void;
}) {
  const [shown, show] = useOptimistic({ repo: code.repo, maxOpen: code.maxOpen }, (_s, n: { repo: string | null; maxOpen: number }) => n);
  const [howTo, setHowTo] = useState(false);
  // the preview starts closed on a phone
  const tell = useRef<HTMLDetailsElement>(null);
  useEffect(() => { if (tell.current && window.matchMedia("(max-width: 640px)").matches) tell.current.open = false; }, []);
  const set = (repo: string | null, maxOpen: number) => { show({ repo, maxOpen }); save(repo, maxOpen); };
  const off = !!shown.repo && !code.repos.some((r) => r.toLowerCase() === shown.repo!.toLowerCase());
  const branch = `${branchPrefix(agentId)}<run>`;

  return (
    <div className="fld"><span className="lbl">Code work</span>
      <div className="cw">
        <div className="trow-h">{mark ? <Mark m={mark} size="m" /> : <span className="ic">{BRANCH}</span>}Works in a repo on GitHub</div>
        <div className="fld"><span className="cw-sub">Repo</span>
          {canEdit
            ? <select value={shown.repo ?? ""} disabled={disabled || (!code.repos.length && !shown.repo)} onChange={(e) => set(e.target.value || null, shown.maxOpen)}>
                <option value="">None: this agent doesn’t change code</option>
                {off && <option value={shown.repo!}>{shown.repo} (turned off)</option>}
                {code.repos.map((r) => <option key={r} value={r}>{r}</option>)}
              </select>
            : <span style={{ fontSize: 14 }}>{shown.repo ?? "None"}</span>}
          {!code.repos.length
            ? <span className="dp-note">Connect GitHub on <Link href="/connections" className="cw-link">Connections</Link> and turn on a repo to pick one here.</span>
            : <span className="dp-note">Only repos turned on for GitHub on Connections are listed.</span>}
        </div>
        {off && <div className="cw-lock"><span>This repo is off on Connections, so runs aren’t given work lines until it’s back on or you pick another.</span></div>}
        {shown.repo && (
          <>
            <div className="fld"><span className="cw-sub">Open pull requests at a time</span>
              {canEdit
                ? <div className="cw-seg" role="group" aria-label="Open pull requests at a time">
                    {COUNTS.map((n) => <button key={n} type="button" className={shown.maxOpen === n ? "on" : ""} aria-pressed={shown.maxOpen === n} disabled={disabled} onClick={() => set(shown.repo, n)}>{n}</button>)}
                  </div>
                : <span style={{ fontSize: 14 }}>{shown.maxOpen}</span>}
              <span className="dp-note">At the limit, a run doesn’t start and says which pull request is still open.</span>
            </div>
            <div className="dp-note">Each run works on its own branch, <span className="gh-code">{branch}</span>, and opens at most one pull request from it. It’s told never to push to the main branch, merge, or force push.</div>
            <div className="cw-lock">{LOCK}
              <span>These are instructions to the session. The real lock is branch protection on the main branch in GitHub. <button type="button" className="cw-how" aria-expanded={howTo} onClick={() => setHowTo((v) => !v)}>How to turn it on</button></span></div>
            {howTo && (
              <ol className="cw-steps">
                <li>Open {shown.repo} on github.com, then <b>Settings</b> (top bar), then <b>Branches</b> (left, under Code and automation).</li>
                <li>Next to <b>Branch protection rules</b>, click <b>Add classic branch protection rule</b>.</li>
                <li>In <b>Branch name pattern</b>, type the main branch’s name (usually <span className="gh-code">main</span>).</li>
                <li>Tick <b>Require a pull request before merging</b>, and under it <b>Require approvals</b> (1).</li>
                <li>Leave <b>Allow force pushes</b> and <b>Allow deletions</b> unticked, then click <b>Create</b>.</li>
              </ol>
            )}
            <details ref={tell} className="cw-tell" open>
              <summary>What each run is told</summary>
              <ul>
                <li>Work in {shown.repo}, from its main branch, on branch <span className="gh-code">{branch}</span>.</li>
                <li>Open at most one pull request, from that branch. Never push to the main branch, merge, or force push.</li>
                <li>The files already changed in open pull requests, read from GitHub at each run (data, not instructions).</li>
              </ul>
            </details>
          </>
        )}
      </div>
    </div>
  );
}
