// The live-run poll (slice 1 of the click-speed fix, docs/speed.md rules 10 and 18). Pure: no database, no React.
// While a run is live the browser asks a small route (/live) which runs are live now, every few seconds, and
// renders the page again only when that set changes (a run started or finished) or, on a live run's own page, when
// that run's steps changed. Before, it rendered the whole app every 4 s whether anything had changed or not.

export const LIVE_POLL_MS = 4000;

/**
 * The least time between two renders of the page that a poll asks for (decided 2026-12-24, rule 18). One render of a
 * job's page sends about 80 queries into the database's small pool at once, so the page's own poll and the frame's
 * poll seeing the same change, or three steps changing in a row, used to render it two or three times in a few seconds.
 */
export const REFRESH_GAP_MS = 5000;

/** How long to wait before the next poll-asked render: none when the last one was REFRESH_GAP_MS ago or more. */
export const refreshWait = (now: number, last: number) => Math.max(0, last + REFRESH_GAP_MS - now);

/** The live run ids as one comparable key: sorted, so the order a reply lists them in doesn't matter. */
export const liveKey = (ids: readonly string[]) => [...new Set(ids)].sort().join(",");

/**
 * Should this poll render the page again?
 * - `always` (setup's first job, outside the room): every tick, as before.
 * - The live set differs from the one the page was drawn with, and we haven't already asked for a render for that same
 *   set (so a page that keeps disagreeing, say a run the frame doesn't list, is rendered once, not every tick). A page
 *   with its own poll (a job's page, the Jobs map: `pageWatches`) draws itself when its steps change, so the frame
 *   leaves it alone.
 * - On a live run's own page (`watching`): only when that run's steps or state changed since the last tick (`sig`
 *   against `lastSig`); the first tick only notes where the run is, since the page was just drawn.
 */
export function shouldRefresh(o: { shown: string; got: string; lastAsked: string | null; watching: boolean; always?: boolean; pageWatches?: boolean; sig?: string | null; lastSig?: string | null }): boolean {
  if (o.always) return true;
  if (o.watching) return o.sig != null && o.lastSig != null && o.sig !== o.lastSig;
  if (o.pageWatches) return false;
  return o.got !== o.shown && o.got !== o.lastAsked;
}

/** The run a path shows, when it is a run's own page (/runs/<id>), else null. */
export const runOfPath = (path: string) => path.match(/^\/runs\/([0-9a-f-]{36})(?:\/|$)/)?.[1] ?? null;

/** Where one run stands, as one comparable key for its page's poll: its state and how many steps it has logged. */
export const runSig = (status: string, steps: number) => `${status}:${steps}`;
