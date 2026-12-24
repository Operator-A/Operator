// Artifacts a Claude task's session made (Claude task artifacts slice 1, to the approved mockup's "Made in Claude" card):
// each one's title and line, labelled as the session's words, and Open in Claude. The link is built in code from the kept
// claude.ai id (core/claude-artifact-rules.ts), so it can only open claude.ai. OPERATOR can't read a private artifact, so
// there is no preview: the card says who can open it.
import { ARTIFACT_WHO, artifactLink, type SessionArtifact } from "@/core/claude-artifact-rules";

const Page = () => (
  <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><rect x="3" y="4" width="18" height="16" rx="2" /><path d="M3 9h18M8 13h8M8 16h5" /></svg>
);
const Out = () => (
  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><path d="M7 17L17 7M9 7h8v8" /></svg>
);

export function ClaudeArtifacts({ items, session = null }: { items: readonly SessionArtifact[]; session?: string | null }) {
  if (!items.length) return null;
  return (
    <div className="ca">
      {items.map((a) => (
        <div key={a.id} className="ca-card">
          <span className="ca-ic"><Page /></span>
          <div className="ca-txt">
            <span className="ca-lab">Made in Claude · the session’s words</span>
            <b className="ca-t">{a.title}</b>
            {a.note && <span className="ca-n">{a.note}</span>}
          </div>
          <a className="jb-btn dark ca-go" href={artifactLink(a)} target="_blank" rel="noopener noreferrer">Open in Claude <Out /></a>
        </div>
      ))}
      <span className="ca-who">{ARTIFACT_WHO}{session && <> <a href={session} target="_blank" rel="noopener noreferrer">Session in Claude</a></>}</span>
    </div>
  );
}
