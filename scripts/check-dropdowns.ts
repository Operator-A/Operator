// Checks the one dropdown (dashboard/components/select.tsx, decided 2026-12-13: every dropdown in the app is the shared
// Select, built on a tested library, never the browser's own list or a hand-made one). Run: npm run check:dropdowns
// 1. No native <select> and no hand-made listbox anywhere in app/, dashboard/ or ee/ outside select.tsx.
// 2. The Select: a labelled combobox button, the picked value shown, a form value under its name, "" kept as "".
// 3. Its look: rows 44px or taller, the ring only for keyboard focus, dark colours, a sheet from the bottom on a phone.
import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { Select } from "../dashboard/components/select";

const read = (p: string) => readFileSync(p, "utf8");
const walk = (dir: string): string[] => readdirSync(dir).flatMap((f) => { const p = join(dir, f); return statSync(p).isDirectory() ? walk(p) : /\.tsx$/.test(f) ? [p] : []; });
const HOME = join("dashboard", "components", "select.tsx");
// Pages the job maps rebuild deletes (decided 2026-12-12); each entry goes when its file goes, and none may be added.
const GOING = new Set(["chains", "agentPage", "newAgentPage", "OrgDay", "layoutEditor", "codeWork", "runsOn"].map((f) => join("dashboard", "components", `${f}.tsx`)));
const stripComments = (s: string) => s.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:])\/\/.*$/gm, "$1");

// ---- 1. one dropdown
const found: string[] = [];
for (const p of ["app", "dashboard", "ee"].flatMap(walk)) {
  if (p === HOME || GOING.has(p)) continue;
  const src = stripComments(read(p));
  if (/<select\b/.test(src)) found.push(`${p}: a native <select>`);
  if (/role="listbox"|role=\{?"option"/.test(src)) found.push(`${p}: a hand-made listbox`);
  if (/@radix-ui\/react-select/.test(src)) found.push(`${p}: Radix Select used directly`);
}
assert.deepEqual(found, [], `use <Select> from dashboard/components/select.tsx:\n${found.join("\n")}`);
assert.equal(JSON.parse(read("package.json")).dependencies["@radix-ui/react-select"], "2.4.4", "the library is pinned");

// ---- 2. the Select
const opts = [{ value: "", label: "Nobody" }, { value: "a", label: "Alpha", hint: "first", icon: "sparkles", tone: "blue" as const }, { value: "b", label: "Beta" }];
const html = (p: Parameters<typeof Select>[0]) => renderToStaticMarkup(createElement(Select, p));
const t = html({ options: opts, value: "a", label: "Who does it", onChange: () => {} });
assert.match(t, /<button[^>]*role="combobox"[^>]*aria-expanded="false"/, "the field is a combobox button, closed");
assert.match(t, /aria-label="Who does it"/, "it carries its name for screen readers");
assert.match(t, /Alpha/, "the picked value shows");
assert.match(t, /class="sel-ic t-blue"/, "the picked row's icon shows in the field");
assert.ok([...t.matchAll(/<select[^>]*>/g)].every((m) => /aria-hidden="true" tabindex="-1"/.test(m[0])), "the only native select is the library's hidden one");
const form = html({ options: opts, defaultValue: "", name: "kind", label: "Kind" });
assert.match(form, /<input type="hidden" name="kind" value=""\/>/, "a form posts \"\" for the empty option, never the stand-in");
assert.match(form, /Nobody/, "the empty option shows its own words");
const ph = html({ options: opts.slice(1), value: "", placeholder: "+ Add a tool", label: "Add" });
assert.match(ph, /data-placeholder/, "no pick shows the placeholder");
const off = html({ options: opts, value: "b", label: "Role", disabled: true });
assert.match(off, /disabled=""/, "a field you can't change is disabled");
const src = read(HOME);
assert.match(src, /position="popper"/, "the list opens under the field, sized to it");
assert.match(src, /<R\.ItemIndicator/, "the picked row is ticked");
assert.match(src, /textValue=\{o\.label\}/, "typing a letter jumps to a row by its words");

// ---- 3. its look
const css = read("app/globals.css");
const block = css.slice(css.indexOf("/* The one dropdown"));
const px = (re: RegExp) => Number(block.match(re)?.[1] ?? 0);
assert.ok(px(/\.sel-row \{[^}]*min-height: (\d+)px/) >= 44, "rows are 44px or taller");
assert.ok(px(/\.sel \{[^}]*height: (\d+)px/) >= 44, "the field is 44px tall");
assert.match(block, /\.sel:focus \{ outline: none; \}\n\.sel:focus-visible \{[^}]*box-shadow/, "the ring shows for keyboard focus only");
assert.match(block, /:root\[data-theme="dark"\] \.sel-pop \{/, "the list has dark colours");
assert.match(block, /:root\[data-theme="dark"\] \.sel-row\[data-highlighted\]/, "the moving highlight has a dark colour");
const phone = block.slice(block.indexOf("@media (max-width: 640px)"));
assert.match(phone, /\.sel \{ font-size: 16px;/, "16px on a phone, so iPhone doesn't zoom");
assert.match(phone, /\[data-radix-popper-content-wrapper\]:has\(> \.sel-pop\) \{[^}]*inset: 0[^}]*align-items: flex-end/, "on a phone the list is a sheet from the bottom");
assert.ok(px(/@media \(max-width: 640px\)[\s\S]*?\.sel-row, \.sel-pop\.rich \.sel-row \{ min-height: (\d+)px/) >= 56, "sheet rows are 56px or taller");
assert.match(block, /prefers-reduced-motion: no-preference/, "it only moves when motion is welcome");
// the agent page, chains and layout editor rules go with those pages
const left = css.split("\n").filter((l) => /(^|[\s,{])select\b[^{;]*\{/.test(l) && !/^\.(apg|apn|ch-row|le-fld)\b/.test(l));
assert.deepEqual(left, [], "no styles left for a native select");

console.log("check:dropdowns ok");
