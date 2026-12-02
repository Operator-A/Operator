// Checks the move from drawers to pages (docs/department-pages.md, "Pages instead of drawers"): a content drawer is a
// component that draws the glass panel over a page (.ag with its .ag-bg backdrop). Slices 1-5 turned them into pages and
// slice 6 put the last editors in place and deleted the drawer CSS, so the list below is empty: any drawer fails. The
// phone's left menu and small yes/no dialogs (Modal in components/client.tsx) are not drawers.
// Run: npm run check:no-drawers
import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";

/** Drawers still to become pages, each with the slice that replaces it. */
const STILL: Record<string, string> = {};

const walk = (d: string): string[] => readdirSync(d).flatMap((n) => { const p = join(d, n); return statSync(p).isDirectory() ? (n === "node_modules" ? [] : walk(p)) : [p]; });
const files = [...walk("dashboard"), ...walk("app")].filter((f) => f.endsWith(".tsx"));
const drawers = files.filter((f) => /["`]ag-bg\b/.test(readFileSync(f, "utf8")));
for (const f of drawers) assert.ok(f in STILL, `${f} draws a drawer over a page. Build it as a page instead (docs/department-pages.md).`);
for (const f of Object.keys(STILL)) assert.ok(drawers.includes(f), `${f} no longer draws a drawer: take it off the list in scripts/check-no-drawers.ts`);

// slice 1: an agent opens on its own page, never in a sheet over another one
for (const f of files) {
  const src = readFileSync(f, "utf8");
  assert.ok(!/\bAgentSheetFor\b|<AgentSheet\b/.test(src), `${f}: an agent opens on its page (/agents/<id>), not in a sheet`);
  // slice 2: a new agent is made on its own page (/agents/new)
  assert.ok(!/\bNewAgentSheet(For)?\b/.test(src), `${f}: New agent is a page (/agents/new), not a sheet`);
  // slice 4: a department's settings and Export are pages (/dept/<id>/settings, /dept/<id>/export)
  assert.ok(!/\b(DeptSettingsFor|ExportSheetFor|ExportSheet)\b|<DeptSettings\b/.test(src), `${f}: settings and Export are pages, not sheets`);
  // slice 5: Add a department, Fill a seat and Upload are the Packs pages (/packs?kind=department, ?seat=, the file tile)
  assert.ok(!/\b(AddDeptSheet(For)?|FillSeatSheet(For)?|UploadSheet|SheetSkel|useSheet)\b/.test(src), `${f}: adding a pack happens on the Packs pages, not in a sheet`);
  // slice 6: the Overview editor, a seat on the chart and a schedule row open in their own place, not in a sheet
  assert.ok(!/\b(SheetBox|le-sheet|org-sheet)\b/.test(src), `${f}: editors open in place, not in a sheet`);
}

// slice 6: the drawer CSS is gone with the last drawer
const css = readFileSync("app/globals.css", "utf8");
assert.ok(!/(^|[\s,}])\.ag\s*[{,.:]/m.test(css.replace(/\.ag-[\w-]+/g, "")), "globals.css: the .ag drawer panel is deleted (slice 6)");
assert.ok(!/\.ag-bg\b/.test(css), "globals.css: the .ag-bg backdrop is deleted (slice 6)");
assert.ok(!/:is\(\.ag,/.test(css), "globals.css: agent page rules name .apg only");
assert.equal(drawers.length, 0);

console.log("check:no-drawers ok (no drawers left)");
