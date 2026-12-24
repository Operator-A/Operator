// Artifacts a Claude task's session made (Claude task artifacts slice 1, decided 2026-12-24): a session that made something
// to look at (a page, a report, pictures, a long draft) publishes it as a Claude artifact and hands its link back in
// finish_run. Only the artifact's id on claude.ai is kept, and code builds the link again from it, so no other address,
// query or fragment can ride along. Its title and line are the session's words and data: shown labelled as theirs, with
// links, email addresses and phone numbers taken out. An artifact never picks a recipient, URL, product or category, and
// the next step doesn't get it (it gets the result's words). Pure, so `npm run check:claude-steps` reads it without a database.
import { scrubMail } from "@/core/gmail-reads-rules";

/** How many artifacts one run keeps, and how long their words may be. */
export const ARTIFACT_CAPS = { max: 3, title: 80, note: 200 } as const;

/** Where on claude.ai an artifact lives: a private one, one published to the web, or a code artifact. */
export type ArtifactPlace = "artifact" | "public/artifacts" | "code/artifact";
export interface SessionArtifact {
  id: string; place: ArtifactPlace;
  /** The session's words: the artifact's title and one line about it. */
  title: string; note: string;
}

const LINK = /^https:\/\/claude\.ai\/(artifact|public\/artifacts|code\/artifact)\/([A-Za-z0-9_-]{10,40})\/?(?:[?#].*)?$/;

/** The link OPERATOR shows for a kept artifact, built in code from its id and place. */
export const artifactLink = (a: Pick<SessionArtifact, "id" | "place">) => `https://claude.ai/${a.place}/${a.id}`;

/** The artifact's place and id from a link a session sent, or null when it isn't a claude.ai artifact link. */
export function artifactOf(link: unknown): { id: string; place: ArtifactPlace } | null {
  if (typeof link !== "string") return null;
  const m = LINK.exec(link.trim());
  return m ? { place: m[1] as ArtifactPlace, id: m[2] } : null;
}

const words = (raw: unknown, max: number) => {
  const s = scrubMail(typeof raw === "string" ? raw : "").replace(/\s+/g, " ").trim();
  return s.length > max ? `${s.slice(0, max - 1).trimEnd()}…` : s;
};

/**
 * finish_run's `artifacts`: up to ARTIFACT_CAPS.max of {link, title, note}. A link that isn't a claude.ai artifact, one
 * already given, or one past the cap is dropped and named in `dropped`; the rest of the call still saves.
 */
export function readArtifacts(raw: unknown): { artifacts: SessionArtifact[]; dropped: string[] } {
  const artifacts: SessionArtifact[] = [], dropped: string[] = [];
  if (raw === undefined || raw === null) return { artifacts, dropped };
  if (!Array.isArray(raw)) return { artifacts, dropped: ["artifacts must be a list of {link, title, note}."] };
  raw.forEach((x, i) => {
    const o = (x && typeof x === "object" ? x : {}) as Record<string, unknown>;
    const at = artifactOf(o.link);
    if (!at) { dropped.push(`Artifact ${i + 1} not saved: its link isn't a claude.ai artifact link (https://claude.ai/artifact/…).`); return; }
    if (artifacts.some((a) => a.id === at.id)) { dropped.push(`Artifact ${i + 1} not saved: the same artifact as one above.`); return; }
    if (artifacts.length >= ARTIFACT_CAPS.max) { dropped.push(`Artifact ${i + 1} not saved: at most ${ARTIFACT_CAPS.max} a run.`); return; }
    artifacts.push({ ...at, title: words(o.title, ARTIFACT_CAPS.title) || "An artifact from Claude", note: words(o.note, ARTIFACT_CAPS.note) });
  });
  return { artifacts, dropped };
}

/** Kept artifacts read back from a saved session, checked again (a row is data too). */
export function savedArtifacts(raw: unknown): SessionArtifact[] {
  if (!Array.isArray(raw)) return [];
  return raw.flatMap((x) => {
    const o = (x && typeof x === "object" ? x : {}) as Record<string, unknown>;
    const at = typeof o.id === "string" && typeof o.place === "string" ? artifactOf(`https://claude.ai/${o.place}/${o.id}`) : null;
    return at ? [{ ...at, title: words(o.title, ARTIFACT_CAPS.title) || "An artifact from Claude", note: words(o.note, ARTIFACT_CAPS.note) }] : [];
  }).slice(0, ARTIFACT_CAPS.max);
}

/** The fire note's line on artifacts: the session decides when it fits. */
export const FIRE_ARTIFACT = `If what you made is something to look at (a page, a report, pictures, a long draft), publish it as a Claude artifact and pass its link in finish_run's artifacts (up to ${ARTIFACT_CAPS.max}, each with a short title and one line on what it is), so the owner can open it from OPERATOR. Only claude.ai artifact links are kept.`;

/** The words under an artifact card: who can open it. */
export const ARTIFACT_WHO = "Opens on claude.ai. Only people who can open it in Claude see it.";
