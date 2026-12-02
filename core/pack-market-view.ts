// What the Packs page's browser side needs (packs slice 4): the card shape, search and filters, and the cost line.
// Kept apart from core/pack-market-rules.ts, which reads the pack files and the tool catalog, so the page's client
// code doesn't pull those in. Pure.
import { usd } from "@/core/cost-rules";

export type PackKind = "department" | "agent";
export interface PackTag { text: string; tone: "" | "ok" | "warn" | "acc" }
export interface PackCost { month: number; perRun: number; atMost: number; byHand: boolean; unknown: boolean }
/** A card on the Packs page. */
export interface MarketCard {
  id: string; kind: PackKind; name: string; about: string; letter: string; hue: string; tags: PackTag[];
  /** The connections it reads, for the Works with filter (tool tile ids). */
  tiles: string[];
  /** Lower-case words search matches: name, about, roles, seats. */
  words: string;
  cost: PackCost;
  version: number;
  /** Where it's from: "Built in", "Community", or one of this business's own ("Uploaded by you"). */
  from: string;
  /** One of this business's own packs (packs slice 6), for the From filter. */
  mine: boolean;
  /** A community pack (packs slice 7), for the From filter. */
  community: boolean;
  /** What an agent pack can ask to do, by name (all start off); empty for a department pack ("Pages instead of drawers" slice 5). */
  can: string[];
}
export type PackFrom = "all" | "builtin" | "community" | "yours";
const fromOf = (c: MarketCard): Exclude<PackFrom, "all"> => (c.mine ? "yours" : c.community ? "community" : "builtin");
/** `kind: "task"` shows the task list instead of the cards (task-first onboarding slice 5). */
export interface MarketFilter { q: string; kind: "all" | PackKind | "task"; tile: string | null; from: PackFrom }

/** The cards a search and filters leave, in the same order. */
export function matchCards(cards: readonly MarketCard[], f: MarketFilter): MarketCard[] {
  const q = f.q.trim().toLowerCase().split(/\s+/).filter(Boolean);
  return cards.filter((c) => (f.kind === "all" || c.kind === f.kind) && (f.from === "all" || fromOf(c) === f.from) && (!f.tile || c.tiles.includes(f.tile)) && q.every((w) => c.words.includes(w)));
}
/** "Nothing matches" in words: what was searched, among which packs. */
export function noMatchWords(f: MarketFilter, tileName: string | null): string {
  const q = f.q.trim().slice(0, 60);
  if (!q && f.kind === "all" && f.from === "all" && !tileName) return "No pack matches.";
  const kind = f.kind === "department" ? "department packs" : f.kind === "agent" ? "agent packs" : "packs";
  const among = f.from === "yours" ? `your ${kind}` : f.from === "builtin" ? `built-in ${kind}` : f.from === "community" ? `community ${kind}` : kind;
  return `No pack matches${q ? ` “${q}”` : ""} among ${among}${tileName ? ` that work with ${tileName}` : ""}.`;
}
/** "About $1.30 a month", or "About $0.40 a run" when nothing in it is scheduled. */
export function costWords(c: PackCost): string {
  if (c.unknown && !c.perRun) return "Cost unknown";
  return c.byHand ? `About ${usd(c.perRun)} a run` : `About ${usd(c.month)} a month`;
}
/** The community packs repo people open a pull request on (packs slice 7). */
export const CATALOG_REPO = "https://github.com/Operator-A/packs";
/** Where a pack's page lives. */
export const packHref = (id: string) => `/packs/${encodeURIComponent(id)}`;
/** The tag on one of this business's own packs: who put it here, and how. */
export const mineTag = (source: "upload" | "export", byMe: boolean) => `${source === "export" ? "Exported" : "Uploaded"}${byMe ? " by you" : ""}`;
/** The Packs page, maybe filtered to one kind. */
export const packsHref = (kind?: PackKind | "task") => (kind ? `/packs?kind=${kind}` : "/packs");

// "Pages instead of drawers" slice 5 (docs/department-pages.md): Add a department, Fill a seat and Upload live on the
// Packs page and a pack's page instead of sheets.

/** A seat id from the address (?seat=), or null. Seats are uuids. */
export const readSeat = (raw: unknown): string | null => (typeof raw === "string" && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(raw) ? raw.toLowerCase() : null);
/** Fill an open seat: the agent packs that fit it, or with a pack, that pack's page with the seat's confirm. */
export const fillSeatHref = (seatId: string, pack?: string | null) => (pack ? `${packHref(pack)}?seat=${encodeURIComponent(seatId)}` : `/packs?kind=agent&seat=${encodeURIComponent(seatId)}`);
/** The seat being filled, as the Packs page and a pack's page name it. */
export interface FillingSeat { id: string; title: string; dept: string; deptId: string; head: string | null }
/** The Packs page's title and the line under it, for the kind showing (or the seat being filled). */
export function packsHead(kind: MarketFilter["kind"], seat?: string | null): { title: string; sub: string } {
  if (seat) return { title: `Fill ${seat}`, sub: "Agent packs that fit this seat. Whatever you pick joins off duty." };
  if (kind === "department") return { title: "Add a department", sub: "Start from a pack, or have your chief of staff design one around your business." };
  if (kind === "agent") return { title: "Add an agent", sub: "An agent pack fills an open seat in a department. It joins off duty." };
  if (kind === "task") return { title: "Add a task", sub: "Pick a job to take off your plate. Everything starts off." };
  return { title: "Packs", sub: "Tasks, departments and agents you can add. Everything starts off." };
}
