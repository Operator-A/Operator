// Checks "Pages instead of drawers" slice 6 (docs/department-pages.md): the last three editors open in their own place on
// the page instead of a sheet over it. The Overview editor's widget settings open inside the widget's own grid cell (with
// its width as a choice), Add a widget is a section in the grid, and Reset asks in the editor's own bar; a seat on the
// org chart opens its editor where its card was; a row of the day's schedule opens its editor under that row. Escape
// closes each one. Small yes/no confirms (Modal) stay. Static checks only: no database, no network.
// Run: npm run check:editors-in-place
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = (f: string) => readFileSync(f, "utf8");
const layout = read("dashboard/components/layoutEditor.tsx");
const chart = read("dashboard/components/OrgChart.tsx");
const day = read("dashboard/components/OrgDay.tsx");
const css = read("app/globals.css");

for (const [name, src] of [["layoutEditor", layout], ["OrgChart", chart], ["OrgDay", day]] as const) {
  assert.ok(!/ag-bg|className="ag\b|className=\{`ag\b/.test(src), `${name} draws no drawer`);
  assert.ok(!src.includes('role="dialog"'), `${name} opens no dialog of its own (a yes/no confirm uses Modal)`);
  assert.ok(!src.includes("router.refresh"), `${name}: no refresh after an action (check:speed)`);
}

// Overview editor: settings in the widget's own cell, the catalog in the grid, Reset in the bar
assert.match(layout, /setting\?\.i === i\) return <Fragment key=\{i\}>\{settings\}<\/Fragment>/, "a widget's settings open in its own place in the grid");
assert.match(layout, /className=\{`ov-cell ov-s\$\{n\} le-set`\}/, "the settings card takes the widget's width");
assert.match(layout, /role="radio" aria-checked=\{n === w\.n\}/, "width is a choice on the settings card");
assert.match(layout, /className="ov-cell ov-s3 le-addp" aria-label="Add a widget"/, "Add a widget is a full-width section in the grid");
assert.match(layout, /sheet\?\.kind === "reset"|sheet\.kind === "reset"/, "Reset asks in the editor's bar");
assert.match(layout, /Keep editing/, "the reset question can be put away");
assert.ok(!/\bSheetBox\b/.test(layout), "SheetBox is gone");
assert.ok(layout.indexOf('className="le-bar"') < layout.indexOf("le-addp"), "the bar sits above the grid");
assert.match(css, /\.le-bar \{[^}]*position: sticky/, "the editor's bar stays in view while scrolling");

// Org chart: a seat's editor is drawn where its card was
assert.match(chart, /open\?\.seat\.id === s\.id \? <SeatEditor/, "the open seat's editor replaces its card");
assert.match(chart, /editor\(s\) \?\? <SeatCard/, "every other seat stays a card");
assert.match(chart, /<section className="org-edit" aria-label=\{`Edit seat \$\{s\.title\}`\}>/, "the editor is a section on the chart");
assert.match(chart, /e\.key === "Escape"/, "Escape closes the seat editor");
assert.ok(!/\bfunction Sheet\b|org-sheet/.test(chart), "the chart's sheet is gone");
assert.match(css, /\.org-edit \{/);

// Day schedule: an agent's editor opens under its row
assert.match(day, /\{edit\?\.id === r\.id && editor\}/, "the schedule editor opens under the agent's row");
assert.match(day, /<section id=\{`od-edit-\$\{r\.id\}`\} className="od-edit"/, "the editor is a section in the timeline");
assert.match(day, /scrollIntoView\(\{ block: "nearest"/, "the opened editor scrolls into view");
assert.match(day, /e\.key === "Escape"/, "Escape closes the schedule editor");
assert.match(day, /<Modal c=\{confirm\.c\}/, "a yes/no confirm stays a small dialog");
assert.match(css, /\.od-edit \{/);

// the drawer CSS left with the last drawer
for (const gone of [".le-sheet", ".le-sh ", ".le-sb", ".le-sf", ".org-sheet", ".ag-bg", ".le-b.sel"]) assert.ok(!css.includes(gone), `globals.css: ${gone} is deleted`);

console.log("check:editors-in-place ok");
