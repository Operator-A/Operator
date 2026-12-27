// Math over a list a run already read (docs/result-pages.md, "Math on a list"; decided 2026-12-27). Every run with a read
// tool gets do_math, like more_rows: it adds up, counts, averages, groups or finds the highest or lowest over every row a
// tool returned in this run, on every page. It calls nothing again, and the answer is a number code made, so finish can
// cite it. A list the tool cut short gives an answer marked partial; mixed currencies, an unknown column and an empty
// match are refused with the reason, never a zero. Pure: no I/O, so check:step-math tests it directly.
import { GIVEN_MAX, MATH } from "./result-pages";
import { localDate } from "./time";

export { MATH };
export const MATH_CAPS = { perRun: 20, keep: 6, values: 20, valueChars: 200, groups: 60, columns: 60, rowChars: 500, /** The most numbers from earlier steps of a job one step is handed. */ given: GIVEN_MAX, /** The most a long run carries to its next hop for do_math. */ hopChars: 1_000_000, /** A longer cell isn't a number or a date; nothing slow ever runs on one. */ cellChars: 60, /** A number past this isn't money or a count. */ biggest: 1e15 } as const;

export const MATH_OPS = ["sum", "count", "average", "highest", "lowest"] as const;
export type MathOp = (typeof MATH_OPS)[number];
/** Math on two numbers code already has. */
export const PAIR_OPS = ["difference", "share", "percent_change"] as const;
export type PairOp = (typeof PAIR_OPS)[number];
export const KEEP_TESTS = ["is", "is_not", "at_least", "at_most", "above", "below", "from", "to"] as const;
export type KeepTest = (typeof KEEP_TESTS)[number];
export const PERIODS = ["value", "day", "week", "month"] as const;
export type Period = (typeof PERIODS)[number];

type Row = Record<string, unknown>;
export interface MathList { name: string; rows: Row[]; /** Why the list isn't whole, or null when it is. */ part: string | null }
export type MathAnswer =
  | { ok: true; data: Record<string, unknown>; numbers: Record<string, number>; /** What each of `numbers` is, as a recap name, for math on two numbers. */ names: Record<string, string>; /** The unit of each of `numbers`: a currency, "%", "points" or "count". */ units: Record<string, string>; /** The overall answer under the name the recap keeps it by; null when there is none. */ metric: { key: string; value: number } | null; line: string; partial: string | null }
  /** `why` is code's words only; `data` is what came from the tool (column names, values), so it is fenced as data. */
  | { ok: false; why: string; data?: Record<string, unknown> };

const isObj = (v: unknown): v is Row => !!v && typeof v === "object" && !Array.isArray(v);
const num = (n: number) => n.toLocaleString("en-US");

// ---- the lists in a result

/** Why a list isn't whole, from what the result itself says about it: "200 of 340", a truncated mark, or more pages. */
function partOf(on: readonly Row[], name: string, rows: number): string | null {
  for (const o of on) {
    if (typeof o.shown === "number" && typeof o.of === "number" && o.shown === rows && o.of > o.shown) return `the tool returned ${num(o.shown)} of ${num(o.of)} rows`;
    if (typeof o.pages === "number" && o.pages > 1) return typeof o.total === "number" && o.total > rows ? `the tool returned ${num(rows)} of ${num(o.total)} rows` : `the tool returned ${num(rows)} rows, one page of ${num(o.pages)}`;
  }
  // a server's own count of everything; a bare `total` may be money, so it counts only beside `pages`
  for (const o of on) for (const k of ["total_count", "totalCount", "total_results", "total_rows"]) if (typeof o[k] === "number" && (o[k] as number) > rows) return `the tool returned ${num(rows)} of ${num(o[k] as number)} rows`;
  const more = (o: Row) => ["truncated", "more_than_read", "has_more", "hasMore", "hasNextPage", "more", "cut"].some((k) => o[k] === true)
    || ["next_cursor", "nextCursor", "next_page_token", "nextPageToken"].some((k) => typeof o[k] === "string" && o[k] !== "")
    || (Array.isArray(o.cut_lists) && o.cut_lists.includes(name))
    || (isObj(o.pageInfo) && o.pageInfo.hasNextPage === true);
  return on.some(more) ? `the tool returned ${num(rows)} rows and there may be more` : null;
}

/** Rows given as arrays beside their `columns` (an uploaded export), as objects by column name; null when they aren't. */
function zipped(o: Row, k: string): Row[] | null {
  const rows = o[k], heads = Array.isArray(o.columns) ? o.columns.map((c) => (isObj(c) ? c.name : c)) : [];
  if (k === "columns" || !heads.length || !heads.every((h) => typeof h === "string") || !Array.isArray(rows) || !rows.length || !rows.every(Array.isArray)) return null;
  return (rows as unknown[][]).map((r) => Object.fromEntries((heads as string[]).map((h, i) => [h, r[i]])));
}

/** Every list of rows in a tool's result, up to 3 levels down, an empty one too. A text reply counts only when it is JSON. */
export function listsIn(result: unknown): MathList[] {
  let data = result;
  if (typeof data === "string") { try { data = JSON.parse(data); } catch { return []; } }
  const out: MathList[] = [];
  const walk = (v: unknown, path: string[], on: Row[]) => {
    if (Array.isArray(v)) {
      if (v.every(isObj)) out.push({ name: path.join(".") || "rows", rows: v, part: partOf(on, path.at(-1) ?? "rows", v.length) });
      return;
    }
    if (!isObj(v) || path.length >= 3) return;
    const zips = new Map(Object.keys(v).flatMap((k) => { const z = zipped(v, k); return z ? [[k, z] as const] : []; }));
    for (const [k, x] of Object.entries(v)) if (!(k === "columns" && zips.size) && k !== "cut_lists") walk(zips.get(k) ?? x, [...path, k], [...on, v]);
  };
  walk(data, [], []);
  return out;
}

// ---- columns

type Col = { name: string; path: string[] };
const norm = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "");

/** The columns of a list, a nested field as "total.amount". */
function columnsOf(rows: readonly Row[]): Col[] {
  const out = new Map<string, Col>();
  const walk = (o: Row, path: string[]) => {
    for (const [k, v] of Object.entries(o)) {
      const p = [...path, k];
      if (isObj(v) && p.length < 3) walk(v, p); else if (!out.has(p.join("."))) out.set(p.join("."), { name: p.join("."), path: p });
    }
  };
  for (const r of rows) walk(r, []);
  return [...out.values()];
}
function findCol(cols: readonly Col[], name: string): Col | null {
  const exact = cols.find((c) => c.name === name);
  if (exact) return exact;
  const near = cols.filter((c) => norm(c.name) === norm(name));
  return near.length === 1 ? near[0] : null;
}
const cell = (r: Row, c: Col): unknown => c.path.reduce<unknown>((v, k) => (isObj(v) && Object.hasOwn(v, k) ? v[k] : undefined), r);

// ---- values

const SYMBOL: Readonly<Record<string, string>> = { $: "USD", US$: "USD", CA$: "CAD", C$: "CAD", A$: "AUD", "€": "EUR", "£": "GBP" };
const CODES: ReadonlySet<string> = new Set(Intl.supportedValuesOf("currency"));

/** A cell as a number, with the currency its own text names; null when it isn't one ("12 oz", "", a list). */
export function readNumber(v: unknown): { n: number; currency: string | null } | null {
  if (typeof v === "number") return Number.isFinite(v) && Math.abs(v) <= MATH_CAPS.biggest ? { n: v, currency: null } : null;
  if (typeof v !== "string" || v.length > MATH_CAPS.cellChars) return null;
  const m = /^(\()?([-−+])?((?:US|CA|C|A)?\$|€|£)?([-−+])?(\d{1,3}(?:,\d{3})+|\d+)?(\.\d+)?([A-Z]{3})?(\))?$/.exec(v.trim().replace(/(\D)\s+|\s+(?=\D)/g, "$1"));
  if (!m || (!m[5] && !m[6]) || !!m[1] !== !!m[8] || (m[2] && m[4]) || (m[7] && !CODES.has(m[7]))) return null;
  const n = Number(`${(m[5] ?? "0").replace(/,/g, "")}${m[6] ?? ""}`);
  if (!(n <= MATH_CAPS.biggest)) return null;
  const neg = !!m[1] || /[-−]/.test(`${m[2] ?? ""}${m[4] ?? ""}`);
  return { n: neg ? -n : n, currency: m[7] ?? (m[3] ? SYMBOL[m[3]] : null) };
}

const realDay = (d: string) => { const t = Date.parse(`${d}T12:00:00Z`); return Number.isFinite(t) && new Date(t).toISOString().slice(0, 10) === d; };
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
/** A cell's calendar day in the business's time zone: a date stays as it is, a moment is read in that zone. */
export function readDay(v: unknown, tz: string): string | null {
  const at = (ms: number) => (Number.isFinite(ms) ? localDate(tz, 0, new Date(ms)) : null);
  if (typeof v === "number") return v >= 1e12 && v < 1e13 ? at(v) : v >= 1e9 && v < 1e10 ? at(v * 1000) : null;
  if (typeof v !== "string" || v.length > MATH_CAPS.cellChars) return null;
  const s = v.trim();
  const iso = /^(\d{4}-\d{2}-\d{2})(?:[T ](\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?) ?(?:(Z|UTC)|([+-]\d{2}):?(\d{2})?)?)?$/i.exec(s);
  if (iso) return !realDay(iso[1]) ? null : iso[3] || iso[4] ? at(Date.parse(`${iso[1]}T${iso[2]}${iso[4] ? `${iso[4]}:${iso[5] ?? "00"}` : "Z"}`)) : iso[1];
  // a spreadsheet export's date, month first as uploads are read (core/export-rules.ts)
  const us = /^(\d{1,2})\/(\d{1,2})\/(\d{4})(?: \d{1,2}:\d{2}(?::\d{2})?(?: ?[AP]M)?)?$/i.exec(s);
  if (us) { const d = `${us[3]}-${us[1].padStart(2, "0")}-${us[2].padStart(2, "0")}`; return realDay(d) ? d : null; }
  const named = /^([A-Z][a-z]{2})[a-z]{0,6}\.? (\d{1,2}), (\d{4})$/.exec(s);
  if (named) { const m = MONTHS.indexOf(named[1]) + 1, d = `${named[3]}-${String(m).padStart(2, "0")}-${named[2].padStart(2, "0")}`; return m && realDay(d) ? d : null; }
  // an email's own date ("Tue, 03 Nov 2026 10:00:00 +0000")
  return /^(?:[A-Z][a-z]{2}, )?\d{1,2} [A-Z][a-z]{2} \d{4} \d{2}:\d{2}(?::\d{2})? (?:[+-]\d{4}|GMT|UTC)/.test(s) ? at(Date.parse(s.split("(")[0].trim())) : null;
}
const mondayOf = (day: string) => { const d = new Date(`${day}T12:00:00Z`); d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7)); return d.toISOString().slice(0, 10); };

const text = (v: unknown): string => (v == null ? "" : typeof v === "object" ? JSON.stringify(v) : String(v)).trim();
const same = (v: unknown, want: string): boolean => {
  if (Array.isArray(v)) return v.some((x) => same(x, want));
  if (text(v).toLowerCase() === want.toLowerCase()) return true;
  const a = readNumber(v), b = readNumber(want);
  return !!a && !!b && a.n === b.n;
};

/** The currency a row's amount is in: a currency field beside it or on the row, its own text, then the column's name. "" when the row has a currency field and it is blank. */
function currencyOf(r: Row, c: Col, own: string | null): string | null {
  let blank = false;
  const beside = c.path.slice(0, -1).reduce<unknown>((v, k) => (isObj(v) ? v[k] : undefined), r);
  for (const o of [beside, r]) {
    if (!isObj(o)) continue;
    for (const [k, v] of Object.entries(o)) if (/(^|_)(currency|ccy)(_code)?$/.test(slug(k))) {
      if (typeof v === "string" && /^[A-Za-z]{3}$/.test(v.trim())) return v.trim().toUpperCase();
      blank = true;
    }
  }
  return own ?? (/(^|_)usd($|_)/.test(slug(c.name)) ? "USD" : blank ? "" : null);
}
/** Whether a column can't be money, by its last word, so rows in two currencies don't matter to it. */
const NOT_MONEY = /(^|_)(count|qty|quantity|units?|items?|days?|orders?|clicks|impressions|results|sessions|views|visits|members|weight|score)$/;
const MONEY = /(^|_)(total|price|cost|amount|value|revenue|spend|spent|paid|due|owed|balance|fee|tax|sales)($|_)/;
const notMoney = (c: Col) => { const s = slug(c.name); return NOT_MONEY.test(s) && !MONEY.test(s); };

// ---- names: a column as a number's key, and in words

const slug = (s: string) => s.replace(/([a-z0-9])([A-Z])/g, "$1_$2").toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "").slice(0, 40).replace(/_+$/, "");
const plain = (s: string, n = 40) => { const t = s.replace(/[\u0000-\u001f\u007f]+/g, " ").replace(/\s+/g, " ").trim(); return t.length > n ? `${t.slice(0, n - 1).trimEnd()}…` : t; };
/** A value a model picked, for the feed's line: short, and never a link or an address. */
const shownValue = (s: string) => (/@|:\/\/|www\.|\.[a-z]{2,}\//i.test(s) ? "a value" : plain(s) || "nothing");
/** A keep test as part of a recap name: "category_software", "date_from_2026_11_01". Words that name a unit are spelled out, so a value never changes what the number counts. */
const keepKey = (k: Keep) => noUnits([slug(k.col.name), ...(k.test === "is" ? [] : [k.test === "is_not" ? "not" : k.test]), ...k.values.map(valueKey).sort()].join("_"));
const noUnits = (s: string) => s.split("_").map((w) => ({ usd: "dollars", days: "day", months: "month" })[w] ?? w).join("_");
/** A value in a name: a minus is spelled out, and a mark is added when spelling it loses something, so two values never share a name. */
const valueKey = (v: string) => {
  const s = slug(v), whole = v.toLowerCase().replace(/^[-−]|[\s_.,:/-]+/g, "") === s.replace(/_/g, "");
  return !v ? "empty" : [...(/^\(?[-−]?\(?[$€£]?\d/.test(v) && /^[-−(]/.test(v) ? ["minus"] : []), ...(s ? [s] : []), ...(whole ? [] : [stamp(v)])].join("_");
};
const lastDay = (first: string) => new Date(Date.UTC(Number(first.slice(0, 4)), Number(first.slice(5, 7)), 0)).toISOString().slice(0, 10);
/** A short stable mark for words too long to spell out. */
const stamp = (s: string) => { let h = 5381; for (const c of s) h = ((h * 33) ^ c.codePointAt(0)!) >>> 0; return h.toString(36); };
const words = (s: string) => slug(s).split("_").filter((w) => w && w !== "usd").join(" ") || "value";
const dayWords = (d: string) => new Date(`${d}T12:00:00Z`).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });
const PREFIX: Readonly<Record<MathOp, string>> = { sum: "total", count: "count", average: "average", highest: "highest", lowest: "lowest" };

function money(n: number, currency: string | null): string {
  if (!currency) return n.toLocaleString("en-US", { maximumFractionDigits: 6 });
  const s = Math.abs(n).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  return `${n < 0 ? "-" : ""}${currency === "USD" ? `$${s}` : `${currency} ${s}`}`;
}

// ---- the arithmetic

const decimals = (n: number) => { const s = String(n); return /e/i.test(s) ? 6 : Math.min(6, (s.split(".")[1] ?? "").length); };
/** Adds in whole cents (or finer, when a value is finer), so 0.1 + 0.2 is 0.3. */
function addUp(ns: readonly number[]): { total: number; d: number } {
  const d = Math.max(2, ...new Set(ns.map(decimals)));
  let t = BigInt(0);
  for (const n of ns) t += BigInt(Math.round(n * 10 ** d));
  return { total: Number(t) / 10 ** d, d };
}
function work(op: MathOp, ns: readonly number[], money: boolean): number {
  if (op === "count") return ns.length;
  if (op === "highest") return ns.reduce((a, b) => (b > a ? b : a));
  if (op === "lowest") return ns.reduce((a, b) => (b < a ? b : a));
  const { total, d } = addUp(ns);
  if (op === "sum") return total;
  const avg = total / ns.length;
  // money to the cent; anything else keeps enough digits that a small average is never a zero
  if (!money && avg !== 0 && Math.abs(avg) < 0.01) return Number(avg.toPrecision(4));
  const k = 10 ** (money ? d : Math.max(d, 4));
  return (Math.sign(avg) * Math.round(Math.abs(avg) * k)) / k || 0;
}

// ---- one calculation

interface Keep { col: Col; test: KeepTest; values: string[] }
interface Used { row: Row; n: number; currency: string | null }

/**
 * Works out one calculation over a result this run already has. `raw` is the model's input, checked here; `tz` is the
 * business's time zone; `taken` is every number key the run already has, so no answer writes over another number.
 */
export function doMath(result: unknown, raw: unknown, tz: string, taken: ReadonlySet<string> = new Set()): MathAnswer {
  const no = (why: string, data?: Record<string, unknown>): MathAnswer => ({ ok: false, why, ...(data ? { data } : {}) });
  const x = isObj(raw) ? raw : {};
  const op = x.do as MathOp;
  if (!MATH_OPS.includes(op)) return no(`do must be one of ${MATH_OPS.join(", ")}`);
  const str = (v: unknown) => (typeof v === "string" ? v.trim().slice(0, MATH_CAPS.valueChars) : "");
  const wantCol = op === "count" ? "" : str(x.column), wantGroup = str(x.group_by), wantList = str(x.list);
  if (op !== "count" && !wantCol) return no(`${op} needs a column`);
  const by: Period = x.by === undefined || x.by === "" ? "value" : (x.by as Period);
  if (!PERIODS.includes(by)) return no(`by must be one of ${PERIODS.join(", ")}`);
  if (x.keep !== undefined && !Array.isArray(x.keep)) return no("keep must be a list");
  const rawKeep = (x.keep ?? []) as unknown[];
  if (rawKeep.length > MATH_CAPS.keep) return no(`keep may hold at most ${MATH_CAPS.keep} tests`);

  // which list: the one named, the only one, or the only one with the columns asked for
  const all = listsIn(result);
  if (!all.some((l) => l.rows.length)) return no("that result has no rows to work with");
  const needs = [wantCol, wantGroup, ...rawKeep.map((k) => str(isObj(k) ? k.column : ""))].filter(Boolean);
  const inIt = { lists: all.slice(0, 20).map((l) => ({ list: plain(l.name, 80), rows: l.rows.length })) };
  let list: MathList | undefined;
  if (wantList) {
    list = all.find((l) => l.name === wantList) ?? all.find((l) => norm(l.name) === norm(wantList));
    if (!list) return no("that result has no list with that name", inIt);
  } else if (all.length === 1) list = all[0];
  else {
    const fits = needs.length ? all.filter((l) => { const c = columnsOf(l.rows); return needs.every((n) => findCol(c, n)); }) : [];
    if (fits.length !== 1) return no("that result has more than one list, so name one in list", inIt);
    list = fits[0];
  }

  if (!list.rows.length) return no("that list is empty: the tool returned no rows in it", { list: plain(list.name, 80) });
  const cols = columnsOf(list.rows);
  const noCol = (what: string) => no(`the list has no column named in ${what}`, { list: plain(list.name, 80), columns: cols.slice(0, MATH_CAPS.columns).map((c) => plain(c.name, 80)) });
  const col = op === "count" ? null : findCol(cols, wantCol);
  if (op !== "count" && !col) return noCol("column");
  const group = wantGroup ? findCol(cols, wantGroup) : null;
  if (wantGroup && !group) return noCol("group_by");
  if (by !== "value" && !group) return no("by needs a date column in group_by");

  const keeps: Keep[] = [];
  for (const k of rawKeep) {
    if (!isObj(k)) return no("each keep test needs a column, a test and values");
    const c = findCol(cols, str(k.column));
    if (!c) return noCol("keep");
    let test = k.test as KeepTest;
    if (!KEEP_TESTS.includes(test)) return no(`a keep test must be one of ${KEEP_TESTS.join(", ")}`);
    const list1 = Array.isArray(k.values) ? k.values : k.values === undefined ? [] : [k.values];
    if (!list1.length || list1.length > MATH_CAPS.values || list1.some((v) => !["string", "number", "boolean"].includes(typeof v))) return no(`a keep test needs 1 to ${MATH_CAPS.values} values`);
    const values = list1.map((v) => String(v).trim().slice(0, MATH_CAPS.valueChars));
    if (test !== "is" && test !== "is_not") {
      if (values.length !== 1) return no(`${test} takes one value`);
      // a day given to at_least or at_most is a date range
      if (realDay(values[0]) && /^\d{4}-\d{2}-\d{2}$/.test(values[0])) test = test === "at_least" ? "from" : test === "at_most" ? "to" : test;
      if ((test === "from" || test === "to") && !(/^\d{4}-\d{2}-\d{2}$/.test(values[0]) && realDay(values[0]))) return no(`${test} needs a day like 2026-11-01`);
      if (test !== "from" && test !== "to" && !readNumber(values[0])) return no(`${test} needs a number`);
    }
    keeps.push({ col: c, test, values });
  }

  // which rows count: a row a test can't read is left out and counted, never guessed
  let noTest = 0, noNumber = 0, noGroup = 0;
  const kept = list.rows.filter((r) => {
    let unread = false;
    for (const k of keeps) {
      const v = cell(r, k.col);
      if (k.test === "is" || k.test === "is_not") {
        if (k.values.some((w) => same(v, w)) !== (k.test === "is")) return false;
      } else if (k.test === "from" || k.test === "to") {
        const d = readDay(v, tz);
        if (!d) unread = true; else if (k.test === "from" ? d < k.values[0] : d > k.values[0]) return false;
      } else {
        const n = readNumber(v), w = readNumber(k.values[0])!.n;
        if (!n) unread = true;
        else if (k.test === "at_least" ? n.n < w : k.test === "at_most" ? n.n > w : k.test === "above" ? n.n <= w : n.n >= w) return false;
      }
    }
    if (unread) noTest++;
    return !unread;
  });
  const keptCols = () => Object.fromEntries(keeps.map((k) => [plain(k.col.name, 80), [...new Set(list.rows.map((r) => plain(text(cell(r, k.col)), 60)))].slice(0, 12)]));
  const unreadWords = noTest ? ` ${num(noTest)} more couldn't be checked: no usable value in a keep column.` : "";
  if (!kept.length) return no(`none of the ${num(list.rows.length)} rows match, so there is nothing to work out.${unreadWords}${list.part ? ` The list is partial (${list.part}), so a match may be missing from it` : ""}`, { list: plain(list.name, 80), some_values: keptCols() });

  const used: Used[] = [];
  for (const row of kept) {
    if (!col) { used.push({ row, n: 1, currency: null }); continue; }
    const v = readNumber(cell(row, col));
    if (!v) { noNumber++; continue; }
    used.push({ row, n: v.n, currency: notMoney(col) ? v.currency : currencyOf(row, col, v.currency) });
  }
  if (!used.length) return no(`none of the ${num(kept.length)} rows kept has a number in that column`, { column: plain(col!.name, 80), some_values: [...new Set(kept.map((r) => plain(text(cell(r, col!)), 60)))].slice(0, 12) });

  // groups, each by a value or by the day, week or month of a date
  let groups: { name: string; rows: Used[] }[] | null = null;
  if (group) {
    const m = new Map<string, Used[]>();
    for (const u of used) {
      const v = cell(u.row, group);
      const d = by === "value" ? null : readDay(v, tz);
      if (by !== "value" && !d) { noGroup++; continue; }
      const k = by === "value" ? text(v) || "(none)" : by === "day" ? d! : by === "week" ? `week of ${mondayOf(d!)}` : d!.slice(0, 7);
      const had = m.get(k);
      if (had) had.push(u); else m.set(k, [u]);
    }
    groups = [...m].map(([name, rows]) => ({ name, rows }));
    if (!groups.length) return no("no row has a date in the group_by column", { group_by: plain(group.name, 80) });
  }
  const inUse = groups ? groups.flatMap((g) => g.rows) : used;
  const currencies = (us: readonly Used[]) => [...new Set(us.map((u) => u.currency).filter((c): c is string => !!c))];
  const inAll = currencies(inUse);
  // two currencies, or one beside rows whose currency is blank, are never worked out together
  const clash = (us: readonly Used[]) => { const c = currencies(us).length; return c > 1 || (c === 1 && us.some((u) => u.currency === "")); };
  const mixed = clash(inUse);
  if (mixed && (!groups || groups.some((g) => clash(g.rows)))) return no(`those rows are ${inAll.length > 1 ? "in more than one currency" : "in one currency and others name none"}, so they can't be worked out together. Keep one currency, or group_by the currency column`, { currencies: inAll.slice(0, 12) });
  const currency = mixed ? null : inAll[0] ?? null;

  // the answer, its keys and the words around it
  const answer = mixed ? null : work(op, inUse.map((u) => u.n), !!currency);
  // finish cites `answer` (and g1, g2 for groups): the model is never handed a name from outside as code's words. The
  // recap's name says which rows it covers, so the same name always means the same thing from one run to the next.
  const numbers: Record<string, number> = answer !== null ? { answer } : {};
  const names: Record<string, string> = {}, units: Record<string, string> = {};
  const unitOf = (c: string | null) => (op === "count" ? "count" : c);
  let metric: { key: string; value: number } | null = null;
  if (answer !== null) {
    const base = slug(op === "count" ? list.name : col!.name) || "rows";
    let key = op === "sum" && /^total(_|$)/.test(base) ? base : `${PREFIX[op]}_${base}`;
    if (currency && !new RegExp(`(^|_)${currency.toLowerCase()}($|_)`).test(key)) key = `${key}_${currency.toLowerCase()}`;
    // from the first to the last day of one month is said as the month
    const month = (k: Keep) => keeps.some((f) => f.col === k.col && f.test === "from" && f.values[0].endsWith("-01") && keeps.some((t) => t.col === k.col && t.test === "to" && t.values[0] === lastDay(f.values[0])) && (k === f || (k.test === "to" && k.values[0] === lastDay(f.values[0])))) ? `${slug(k.col.name)}_${k.values[0].slice(0, 7).replace("-", "_")}` : null;
    const which = [...new Set(keeps.map((k) => month(k) ?? keepKey(k)))].sort().join("_and_");
    if (which) key = `${key}_${which.length > 80 ? `${which.slice(0, 80)}_${stamp(which)}` : which}`;
    names.answer = key;
    const u = unitOf(currency);
    if (u) units.answer = u;
    if (list.part) key = `${key}_partial`;
    let free = key;
    for (let i = 2; taken.has(free); i++) free = `${key}_${i}`;
    metric = { key: free, value: answer };
  }
  const worked = groups?.map((g) => ({ ...g, currency: currencies(g.rows)[0] ?? null, answer: work(op, g.rows.map((u) => u.n), currencies(g.rows).length > 0) }));
  worked?.sort((a, b) => (by !== "value" ? (a.name < b.name ? -1 : 1) : Math.abs(b.answer) - Math.abs(a.answer)));
  const shown = worked?.slice(0, MATH_CAPS.groups);
  shown?.forEach((g, i) => {
    numbers[`g${i + 1}`] = g.answer;
    names[`g${i + 1}`] = [PREFIX[op], slug(op === "count" ? list.name : col!.name), ...(g.currency ? [g.currency.toLowerCase()] : []), noUnits(valueKey(g.name))].join("_");
    const u = unitOf(g.currency);
    if (u) units[`g${i + 1}`] = u;
  });
  const pickRow = (op === "highest" || op === "lowest") && !groups ? inUse.find((u) => u.n === answer)?.row : undefined;
  const left = { ...(noTest ? { no_usable_value_in_a_keep_column: noTest } : {}), ...(noNumber ? { no_usable_number: noNumber } : {}), ...(noGroup ? { no_usable_date_to_group_by: noGroup } : {}) };
  const data: Record<string, unknown> = {
    do: op, list: plain(list.name, 80), ...(col ? { column: plain(col.name, 80) } : {}),
    ...(answer !== null ? { answer } : {}), ...(currency ? { currency } : {}),
    rows_used: inUse.length, rows_in_list: list.rows.length,
    ...(Object.keys(left).length ? { rows_left_out: left } : {}),
    ...(shown ? { groups: shown.map((g, i) => ({ key: `g${i + 1}`, group: plain(g.name, 80), answer: g.answer, ...(mixed && g.currency ? { currency: g.currency } : {}), rows: g.rows.length })), ...(worked!.length > shown.length ? { groups_not_shown: worked!.length - shown.length } : {}) } : {}),
    ...(pickRow ? { row: plain(JSON.stringify(pickRow), MATH_CAPS.rowChars) } : {}),
    ...(list.part ? { partial: list.part } : {}),
  };

  // the feed's line, written by code
  const noun = words(list.name.split(".").pop()!);
  const of = inUse.length === list.rows.length ? `all ${num(list.rows.length)} ${noun}` : `${num(inUse.length)} of ${num(list.rows.length)} ${noun}`;
  const head = op === "count" ? `Counted ${of}` : op === "sum" ? `Added up ${words(col!.name)} for ${of}` : op === "average" ? `Averaged ${words(col!.name)} over ${of}` : `Found the ${op} ${words(col!.name)} in ${of}`;
  const froms = keeps.filter((k) => k.test === "from").map((k) => k.values[0]).sort(), tos = keeps.filter((k) => k.test === "to").map((k) => k.values[0]).sort();
  const from = froms.at(-1), to = tos[0];
  const when = from && to ? `${dayWords(from)} to ${dayWords(to)}` : from ? `from ${dayWords(from)}` : to ? `up to ${dayWords(to)}` : "";
  const some = (v: readonly string[]) => [...v.slice(0, 3).map(shownValue), ...(v.length > 3 ? [`${v.length - 3} more`] : [])].join(" or ");
  const tests = keeps.filter((k) => k.test !== "from" && k.test !== "to").map((k) => k.test === "is_not" ? `leaving out ${words(k.col.name)} ${some(k.values)}` : `${words(k.col.name)} ${k.test === "is" ? "is" : k.test.replace("_", " ")} ${some(k.values)}`);
  const grouped = group ? `by ${by === "value" ? words(group.name) : by}` : "";
  const result1 = answer !== null ? money(answer, currency) : `${num(groups!.length)} groups`;
  const line = `${[head, when, ...tests, grouped].filter(Boolean).join(", ")}: ${result1}${list.part ? " (partial list)" : ""}`;
  return { ok: true, data, numbers, names, units, metric, line: plain(line, 300), partial: list.part };
}

/** The read results a long run takes to its next hop: the newest that fit in MATH_CAPS.hopChars. */
export function carryRead<T>(read: ReadonlyMap<number, T>, cap: number = MATH_CAPS.hopChars): [number, T][] {
  const out: [number, T][] = [];
  let used = 0;
  for (const e of [...read].reverse()) { used += JSON.stringify(e).length; if (used <= cap) out.unshift(e); else used -= JSON.stringify(e).length; }
  return out;
}

// ---- math on two numbers

/** What code keeps beside a step's numbers, saved with the step so a later step of the job can compare them. */
export interface About {
  names: Record<string, string>;
  units: Record<string, string>;
  /** Why the numbers cover only part of a list, or null. */
  partial: string | null;
  trusted: boolean;
  /** What the tool was asked for, like "last_month", which tells two calls of one tool apart. */
  tag: string;
}
/**
 * A number code already has: a tool's, a calculation's, or one an earlier step of the same job run got. `name` is its recap
 * name; `unit` is a currency, "%", "points" or "count", and null when nothing says.
 */
export interface Known { value: number; name: string; unit: string | null; partial: string | null; trusted: boolean; tag: string }

/** A tool's own number's unit, from the name code gave it. */
const COUNTED = /(^|_)(count|qty|quantity|units?|items?|rows|orders?|customers|transactions|charges|clicks|impressions|results|sessions|views|visits|members|invoices|deals|products|leads|campaigns|events|people|contacts)$/;
const unitIn = (name: string) => {
  const s = slug(name), w = s.split("_");
  return w.includes("usd") ? "USD" : w.includes("pct") || w.includes("percent") ? "%" : w.includes("rate") || w.includes("margin") ? "rate" : COUNTED.test(s) && !MONEY.test(s) ? "count" : null;
};
/**
 * What to keep beside a tool's own numbers: a read that stopped before the end of its list gives partial numbers, unless
 * the tool says they are whole, and a money number is in the currency the result names.
 */
export function aboutTool(result: unknown, input: unknown, trusted: boolean, out: { numbers?: Record<string, number>; whole?: boolean } = {}): About {
  const cut = isObj(result) && out.whole !== true && (result.truncated === true || result.more_than_read === true);
  const c = isObj(result) && typeof result.currency === "string" ? result.currency.trim().toUpperCase() : "";
  const units = CODES.has(c) ? Object.fromEntries(Object.keys(out.numbers ?? {}).filter((k) => !unitIn(k) && MONEY.test(slug(k))).map((k) => [k, c])) : {};
  return { names: {}, units, partial: cut ? "the tool stopped before the end of its list" : null, trusted, tag: tagOf(input) };
}
const tagOf = (input: unknown) => { const s = isObj(input) ? Object.values(input).map(text).filter(Boolean).join(" ") : ""; return s ? valueKey(s) : ""; };
/** One of a step's numbers, with what code kept beside it. A step with nothing kept is taken as untrusted. */
export function knownOf(numbers: unknown, key: string, about: About | null): Known | null {
  const value = isObj(numbers) && Object.hasOwn(numbers, key) ? numbers[key] : undefined;
  if (typeof value !== "number" || !Number.isFinite(value)) return null;
  const own = <T,>(o: Record<string, T> | undefined) => (o && Object.hasOwn(o, key) ? o[key] : undefined);
  return { value, name: own(about?.names) ?? key, unit: own(about?.units) ?? (own(about?.names) ? null : unitIn(key)), partial: about?.partial ?? null, trusted: about?.trusted === true, tag: about?.tag ?? "" };
}
const isMoney = (u: string | null) => !!u && CODES.has(u);
const UNIT_WORDS: Readonly<Record<string, string>> = { "%": "a percentage", points: "percentage points", count: "a count", rate: "a rate" };
/** b's name without the words it shares with the start of a's, so "total_2026_11_from_2026_10" says both months; a number in it is never split. */
const tail = (a: string, b: string) => {
  const x = a.split("_"), y = b.split("_");
  let i = 0;
  while (i < y.length && x[i] === y[i]) i++;
  if (i === y.length) return b;
  while (i > 0 && /^\d/.test(y[i - 1])) i--;
  return y.slice(i).join("_");
};
const pct = (n: number) => (n !== 0 && Math.abs(n) < 0.01 ? Number(n.toPrecision(2)) : (Math.sign(n) * Math.round(Math.abs(n) * 100)) / 100 || 0);

/**
 * a minus b, a as a share of b, or the change from b to a in percent. Nothing is guessed: dividing by zero, two currencies,
 * and a share or change between a negative and a positive are refused. Two negatives (money out) are compared by size, so
 * spending 200 after 100 is up 100%.
 */
export function mathOnTwo(op: PairOp, a: Known, b: Known, taken: ReadonlySet<string> = new Set()): MathAnswer {
  const no = (why: string): MathAnswer => ({ ok: false, why });
  if (!Number.isFinite(a.value) || !Number.isFinite(b.value) || Math.max(Math.abs(a.value), Math.abs(b.value)) > MATH_CAPS.biggest) return no("both a and b must be numbers");
  const said = (u: string) => UNIT_WORDS[u] ?? `in ${u}`;
  if (a.unit && b.unit && a.unit !== b.unit) return no(`a is ${said(a.unit)} and b is ${said(b.unit)}, so they can't be compared`);
  let answer: number;
  if (op === "difference") answer = addUp([a.value, -b.value]).total;
  else {
    if (b.value === 0) return no("b is zero, and nothing can be divided by zero. Give the two numbers as they are");
    if (a.value * b.value < 0) return no(`one is negative and the other isn't, so a ${op === "share" ? "share" : "percent change"} would mislead. Use difference`);
    const x = Math.abs(a.value), y = Math.abs(b.value);
    answer = pct(((op === "share" ? x : x - y) / y) * 100);
  }
  const partial = a.partial ?? b.partial;
  // a currency only one of them names is never put on the answer
  const currency = op === "difference" && a.unit === b.unit && isMoney(a.unit) ? a.unit : null;
  const unit = op !== "difference" ? "%" : a.unit !== b.unit ? null : a.unit === "%" ? "points" : a.unit;
  // two numbers with one name are told apart by what each tool was asked for
  const apart = a.name === b.name && a.tag !== b.tag;
  const full = (k: Known) => noUnits(apart && k.tag ? `${k.name}_${k.tag}` : k.name);
  const both = `${full(a)}_${op === "share" ? "of" : op === "difference" ? "less" : "from"}_${tail(full(a), full(b))}`;
  const head = op === "difference" ? (unit === "points" ? "difference_points" : "difference") : `${op === "share" ? "share" : "change"}_pct`;
  const long = `${head}_${both}`;
  const name = `${long.length > 120 ? `${long.slice(0, 110)}_${stamp(long)}` : long}${currency ? `_${currency.toLowerCase()}` : ""}`;
  const key = partial ? `${name}_partial` : name;
  let free = key;
  for (let i = 2; taken.has(free); i++) free = `${key}_${i}`;
  const show = (n: number, u: string | null) => `${money(n, isMoney(u) ? u : null)}${u === "%" ? "%" : u === "points" ? " points" : ""}`;
  const [aw, bw] = [show(a.value, a.unit), show(b.value, b.unit)];
  const line = op === "difference" ? `Took ${bw} from ${aw}: ${show(answer, unit)}`
    : op === "share" ? `Worked out ${aw} as a share of ${bw}: ${show(answer, "%")}`
    : `Worked out the change from ${bw} to ${aw}: ${answer === 0 ? "no change" : `${answer > 0 ? "up" : "down"} ${show(Math.abs(answer), "%")}`}`;
  const unsure = !a.unit !== !b.unit && isMoney(a.unit ?? b.unit) ? `${a.unit ? "b" : "a"} doesn't say what currency it is in, if any` : null;
  return {
    ok: true, numbers: { answer }, names: { answer: name }, units: unit ? { answer: unit } : {}, metric: { key: free, value: answer }, line: `${line}${partial ? " (partial list)" : ""}`, partial,
    data: { do: op, a: a.value, b: b.value, answer, ...(op !== "difference" ? { unit: "percent" } : currency ? { currency } : unit === "points" ? { unit: "percentage points" } : {}), ...(op !== "difference" && a.value < 0 ? { compared: "by size, since both are negative" } : {}), ...(unsure ? { note: unsure } : {}), ...(partial ? { partial } : {}) },
  };
}

/** A number an earlier step of the same job run already has, with the code a calculation names it by (e1, e2). `how` is where that step got it. */
export interface Given extends Known { id: string; from: string; how: string }
/** One saved tool call of a done step (run_steps). `input.about` and `input.said` are code's. */
export interface GivenCall { tool: string | null; input: unknown; numbers: unknown }
export function givenOf(steps: readonly { title: string; value: number | null; calls: readonly GivenCall[] }[]): Given[] {
  const out: (Omit<Given, "id"> & { rank: number })[] = [], seen = new Set<string>();
  steps.forEach((s, at) => {
    if (s.value !== null && Number.isFinite(s.value)) out.push({ value: s.value, name: slug(s.title) || "number", unit: null, partial: null, trusted: true, tag: "", from: s.title, how: "the step's own number", rank: -1 });
    let nth = 0;
    for (const c of s.calls) {
      const { about, said, ...asked } = isObj(c.input) ? c.input : ({} as Row);
      const kept = isObj(about) && isObj(about.names) && isObj(about.units) ? (about as unknown as About) : null;
      const how = c.tool === MATH && typeof said === "string" ? `${said}${kept?.tag ? ` (from a read of ${kept.tag.replace(/_/g, " ")})` : ""}` : plain(`${c.tool ?? "a tool"} ${Object.entries(asked).map(([k, v]) => `${k} ${text(v)}`).join(", ")}`, 160);
      for (const key of isObj(c.numbers) ? Object.keys(c.numbers) : []) {
        const k = knownOf(c.numbers, key, kept);
        // the same call made twice gives the same number once
        const mark = k && JSON.stringify([at, k.name, k.value, how, key]);
        if (!k || !mark || seen.has(mark)) continue;
        seen.add(mark);
        out.push({ ...k, from: s.title, how, rank: c.tool === MATH && key === "answer" ? 0 : c.tool === MATH ? 1e6 + nth++ : 1 + nth++ });
      }
    }
  });
  // each step's own number and calculations first, then tools' numbers a step at a time, a grouped answer's groups last, so
  // one step with many numbers never pushes out another step's
  return out.sort((a, b) => a.rank - b.rank).slice(0, MATH_CAPS.given).map(({ rank: _, ...x }, i) => ({ ...x, id: `e${i + 1}` })); // eslint-disable-line @typescript-eslint/no-unused-vars
}

/** Said under a read result that has rows, so the model knows it can work with all of them. */
export const mathNote = (step: number) => `\nTo add up, count, average, group or find the highest or lowest over the rows above, call ${MATH} with step ${step}: it covers every row on every page.`;

/** Which number: one shown under a tool result, or one from an earlier step of the job. A number typed in is never taken. */
const NUMBER_REF = {
  type: "object",
  properties: {
    step: { type: "integer", description: "The step number it is shown under." },
    key: { type: "string", description: "Its name there, like answer, g2 or cash_usd." },
    earlier: { type: "string", description: "Or, for a number from an earlier step of the job, its code, like e1." },
  },
} as const;

/** The do_math tool, as the model sees it. */
export const MATH_TOOL = {
  name: MATH,
  description: `Does the math in code over the rows a tool returned earlier in this run, on every page, read or not. Use it for every total, count, average, highest or lowest you need and no tool gave you. It also compares two numbers a tool, a calculation or an earlier step already gave: the difference, a share, or the percent change, like this month against last. Never work a number out yourself. It calls nothing again. At most ${MATH_CAPS.perRun} calculations a run.`,
  input_schema: {
    type: "object",
    properties: {
      step: { type: "integer", description: "The step number of the tool result with the rows. Not needed for difference, share or percent_change." },
      list: { type: "string", description: "Which list in that result, by its name, like charges. Leave it out when there is only one." },
      do: { type: "string", enum: [...MATH_OPS, ...PAIR_OPS], description: "sum adds up a column; count counts the rows kept. difference is a minus b; share is a as a percent of b; percent_change is the change from b (before) to a (now)." },
      a: { ...NUMBER_REF, description: "For difference, share and percent_change: the first number (the part, or now)." },
      b: { ...NUMBER_REF, description: "The second number (the whole, or before)." },
      column: { type: "string", description: "The column to work on, named as in the rows; a nested one like total.amount. Not needed for count." },
      keep: {
        type: "array", maxItems: MATH_CAPS.keep, description: "Only rows that pass every test. Leave it out for all rows.",
        items: {
          type: "object",
          properties: {
            column: { type: "string" },
            test: { type: "string", enum: [...KEEP_TESTS], description: "is and is_not match any of the values; at_least, at_most, above and below take one number; from and to take one day, both counted." },
            values: { type: "array", items: { type: "string" }, description: "Like [\"Software\"], [\"100\"] or [\"2026-11-01\"]. An empty string matches an empty cell." },
          },
          required: ["column", "test", "values"],
        },
      },
      group_by: { type: "string", description: "Also give one answer for each value of this column." },
      by: { type: "string", enum: [...PERIODS], description: "For a date in group_by: one answer for each day, week (from Monday) or month." },
    },
    required: ["do"],
  },
} as const;
