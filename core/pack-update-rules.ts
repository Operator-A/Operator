// A newer version of a pack, offered to a department installed from an older one (docs/packs.md, packs slice 3b,
// mockup screen 5). Worked out here with no database, so `npm run check:pack-install` can test it. What changed is
// worked out in code; saving it writes each changed agent's spec as a draft version beside what runs (never live by
// itself), and keeps what belongs to this business: the agent's name, its granted actions and custom tools, its
// Notion pages, report page and whose results it reads. Chains, goals and seats are never changed by an update.

/** A pack tag as saved on a department or agent: "store-analytics@1". */
export function readTag(tag: unknown): { id: string; version: number } | null {
  const m = typeof tag === "string" ? /^([a-z][a-z0-9-]{1,30})@(\d{1,4})$/.exec(tag) : null;
  return m ? { id: m[1], version: Number(m[2]) } : null;
}

export interface DiffLine { mark: "+" | "~" | "="; text: string }
