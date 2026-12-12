// Jobs slice 2, part 2 (docs/job-maps.md, decided 2026-12-12): a saved chain becomes a job with the same steps and start.
// Pure rules, tested by `npm run check:jobmaps`. Code builds the map; nothing runs until the owner opens it in the editor
// and saves it, and that save is the grant, as for any job. The chain is turned off in the same save, so the work never
// runs twice.
import { BY_HAND, JOB_DAYS, JOBMAP_CAPS, keyFor, type Catalog, type JobStart } from "@/core/jobmap-rules";

/** A chain as saved in crew_flow, only the parts a job keeps. */
export interface OldChain {
  key: string; name: string; on: boolean;
  start: { type: string; days?: string; time?: string };
  steps: { agent?: string; ask?: { model: string; prompt: string }; ok?: { note?: string }; image?: unknown }[];
}
/** An agent a chain step names: its name and its active spec. */
export interface OldAgent { id: string; name: string; model: string; directive: string; tools: readonly string[]; goodResult: string }

const DAYS_OK = (d: unknown) => typeof d === "string" && (JOB_DAYS.includes(d as never) || /^on:[0-6]{1,7}$/.test(d));

/**
 * The job a chain becomes, as the editor's raw map, plus a note for each thing that couldn't come across. An agent step
 * becomes a model step with the agent's model, instructions and read tools; Ask a model a model step; Wait for my OK
 * your tick; Make an image is left out (pictures come to jobs in slice 5). Each step waits on the one before, as in the
 * chain. Writes an agent held don't come across: a job's write is a tool step the owner picks.
 */
export function chainToMap(c: OldChain, agents: ReadonlyMap<string, OldAgent>, cat: Catalog, fallbackModel: string): { map: Record<string, unknown>; notes: string[] } {
  const notes: string[] = [];
  const steps: Record<string, unknown>[] = [];
  const taken = new Set<string>();
  const model = (m: string, who: string) => {
    if (cat.models.has(m)) return m;
    notes.push(`${who} used a model that isn't on the list; it now uses ${fallbackModel}.`);
    return fallbackModel;
  };
  for (const s of c.steps.slice(0, JOBMAP_CAPS.steps)) {
    const before = steps.at(-1)?.key as string | undefined;
    const waitsOn = before ? [before] : [];
    if (s.agent) {
      const a = agents.get(s.agent);
      const title = (a?.name ?? s.agent).slice(0, 80);
      const reads = (a?.tools ?? []).filter((t) => ["read", "calculate"].includes(cat.tools[t]?.kind ?? ""));
      const writes = (a?.tools ?? []).filter((t) => cat.tools[t]?.kind === "action");
      if (!a) notes.push(`${title} couldn't be read, so its step needs instructions.`);
      if (writes.length) notes.push(`${title} could also ${writes.map((t) => cat.tools[t]?.label ?? t).join(", ")}; add a tool step for any of those you still want.`);
      const key = keyFor(title, taken); taken.add(key);
      steps.push({ key, title, kind: "model", model: model(a?.model ?? "", title), instructions: a?.directive || `Do ${title}'s work and report what you found.`, tools: reads, doneWhen: a?.goodResult || "It reports what it found", waitsOn, shape: "text" });
    } else if (s.ask) {
      const key = keyFor("Ask a model", taken); taken.add(key);
      steps.push({ key, title: "Ask a model", kind: "model", model: model(s.ask.model, "Ask a model"), instructions: s.ask.prompt || "Answer from the step before.", tools: [], doneWhen: "It answers", waitsOn, shape: "text" });
    } else if (s.ok) {
      const title = (s.ok.note || "Check the result").slice(0, 80);
      const key = keyFor(title, taken); taken.add(key);
      steps.push({ key, title, kind: "you", ask: "done", options: [], unit: "", doneWhen: "", waitsOn });
    } else if (s.image) {
      notes.push("A Make an image step was left out: pictures come to jobs later.");
    }
  }
  let start: JobStart = BY_HAND;
  if (c.start.type === "schedule" && DAYS_OK(c.start.days) && typeof c.start.time === "string") start = { type: "schedule", days: c.start.days as never, time: c.start.time };
  else if (c.start.type !== "button" && c.start.type !== "schedule") notes.push("It started on an event or after another chain; it starts by hand for now.");
  return { map: { title: c.name.slice(0, 80) || "Moved chain", why: "Moved from a chain.", budgetUsd: JOBMAP_CAPS.budgetUsd.start, steps, start }, notes };
}

/** The chains still to move: saved ones with steps that no job came from yet. */
export const toMove = (chains: readonly OldChain[], moved: ReadonlySet<string>) => chains.filter((c) => c.steps.length > 0 && !moved.has(c.key));

/** The model a moved step uses when its own isn't on the list. */
export const MOVE_MODEL = "claude-sonnet-5-5";
