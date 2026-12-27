// Tool results that never get cut off (docs/result-pages.md). A tool result bigger than one page is split by code into
// pages of whole rows: the model gets page 1 and a note, and reads the rest with more_rows from what this run already
// fetched (no new call to the service, so the numbers code worked out over the whole result still match). Only a single
// row bigger than a whole page is cut, and it says so. Pure: no I/O, so check:pages tests it directly.

/** Caps in code: the most one page may hold, and the most one run may read through more_rows. */
export const RESULT_PAGES = { pageChars: 12_000, runChars: 60_000 } as const;

/** The built-in tool every run with a read tool gets. */
export const MORE_ROWS = "more_rows";
/** The other one: math over the rows of any result (core/step-math-rules.ts). */
export const MATH = "do_math";
/** The most numbers from earlier steps of a job one step is handed for do_math. */
export const GIVEN_MAX = 40;

export type Paged = {
  /** The pages, each at most pageChars (but for a single row too big for any page, cut and marked). */
  pages: string[];
  /** The list the rows came from ("codes"), or null when the result was split as text. */
  list: string | null;
  /** How many rows the list has (0 for text). */
  total: number;
  /** Each page's first and last row, counted from 1 (empty for text). */
  ranges: [number, number][];
};

const cutRow = (s: string, n: number) => (s.length > n ? `${s.slice(0, n)}… [one row too big for a page; ${s.length - n} more characters cut]` : s);

type Found = { path: (string | number)[]; rows: unknown[]; size: number };

/** The longest list in the data (by its JSON size), looked for up to 3 levels down. */
function longestList(data: unknown, path: (string | number)[] = [], depth = 0): Found | null {
  let best: Found | null = null;
  const take = (f: Found | null) => { if (f && (!best || f.size > best.size)) best = f; };
  if (Array.isArray(data)) {
    if (data.length > 1) take({ path, rows: data, size: JSON.stringify(data).length });
    return best;
  }
  if (data && typeof data === "object" && depth < 3) {
    for (const [k, v] of Object.entries(data as Record<string, unknown>)) take(longestList(v, [...path, k], depth + 1));
  }
  return best;
}

/** The data with the list at `path` swapped for `rows` (everything else as it was). */
function withRows(data: unknown, path: (string | number)[], rows: unknown[]): unknown {
  if (!path.length) return rows;
  const [k, ...rest] = path;
  const o = data as Record<string, unknown>;
  return { ...o, [k]: withRows(o[k as string], rest, rows) };
}

/** Text split into pages at line ends; a line longer than a page is split where it must be. */
function textPages(text: string, n: number): string[] {
  const pages: string[] = [];
  let cur = "";
  const push = () => { if (cur) pages.push(cur); cur = ""; };
  for (let line of text.split("\n")) {
    while (line.length > n) { push(); pages.push(line.slice(0, n)); line = line.slice(n); }
    if (cur.length + (cur ? 1 : 0) + line.length > n) push();
    cur = cur ? `${cur}\n${line}` : line;
  }
  push();
  return pages.length ? pages : [""];
}

/**
 * Splits one tool result into pages. `text` is what the model would have been handed (a server's own text, or the data
 * as JSON); `data` is the parsed result, or a string for a server's text reply. A result that fits is one page, as is.
 */
export function pageResult(data: unknown, text: string, n: number = RESULT_PAGES.pageChars): Paged {
  if (text.length <= n) return { pages: [text], list: null, total: 0, ranges: [] };
  const asText = (): Paged => ({ pages: textPages(text, n), list: null, total: 0, ranges: [] });
  if (typeof data === "string" || data === null || typeof data !== "object") return asText();
  const found = longestList(data);
  if (!found) return asText();
  const base = JSON.stringify(withRows(data, found.path, [])).length;
  // the rest of the result has to fit on every page with room for at least one row
  if (base >= n / 2) return asText();
  const sizes = found.rows.map((r) => JSON.stringify(r ?? null).length);
  const pages: string[] = [];
  const ranges: [number, number][] = [];
  for (let i = 0; i < found.rows.length;) {
    let j = i, used = base;
    while (j < found.rows.length && used + sizes[j] + (j > i ? 1 : 0) <= n) { used += sizes[j] + (j > i ? 1 : 0); j++; }
    if (j === i) {
      // one row bigger than a whole page: it goes on its own page, cut and marked
      const row = cutRow(JSON.stringify(found.rows[i] ?? null), n - base - 120);
      pages.push(JSON.stringify(withRows(data, found.path, [{ cut_row: row }])));
      j = i + 1;
    } else pages.push(JSON.stringify(withRows(data, found.path, found.rows.slice(i, j))));
    ranges.push([i + 1, j]);
    i = j;
  }
  const key = [...found.path].reverse().find((p) => typeof p === "string");
  return { pages, list: typeof key === "string" ? key : "rows", total: found.rows.length, ranges };
}

/** Said under a page so the model knows there is more and how to read it. */
export function pageNote(p: Paged, step: number, page: number): string {
  if (p.pages.length < 2) return "";
  const of = `Page ${page} of ${p.pages.length} of this result`;
  const what = p.list ? `: rows ${p.ranges[page - 1][0]} to ${p.ranges[page - 1][1]} of ${p.total} in "${p.list}"` : "";
  const next = page < p.pages.length ? ` Read page ${page + 1} with ${MORE_ROWS} (step ${step}, page ${page + 1}); the numbers above cover the whole result.` : " That is the last page.";
  return `\n${of}${what}.${next}`;
}

/** The more_rows tool, as the model sees it. */
export const MORE_ROWS_TOOL = {
  name: MORE_ROWS,
  description: `Reads the next page of a tool result from earlier in this run that was too long for one page. It calls nothing again: it reads what that tool already returned. At most ${RESULT_PAGES.runChars.toLocaleString("en-US")} characters of extra pages a run.`,
  input_schema: {
    type: "object",
    properties: {
      step: { type: "integer", description: "The step number given in the page note." },
      page: { type: "integer", description: "The page to read, from 2." },
    },
    required: ["step", "page"],
  },
} as const;

/** Why more_rows can't hand a page, or null when it can. */
export function refusePage(p: Paged | undefined, page: unknown, readSoFar: number, cap: number = RESULT_PAGES.runChars): string | null {
  if (!p) return "that step has no paged result in this run";
  if (!Number.isInteger(page) || (page as number) < 2 || (page as number) > p.pages.length) return `page must be from 2 to ${p.pages.length}`;
  if (readSoFar + p.pages[(page as number) - 1].length > cap) return `this run already read ${readSoFar.toLocaleString("en-US")} characters of extra pages, and one run may read at most ${cap.toLocaleString("en-US")}`;
  return null;
}

/** Said in the run's result note when more_rows refused for the read cap, so a job step can block honestly. */
export const READ_CAP_WORDS = "had more to read than one run may";
