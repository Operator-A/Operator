// Import a SKILL.md (docs/skills.md, skills library slice 3, decided 2026-12-10): a skill written for Claude or another agent
// tool becomes a skill in the library, words only. Its front matter's name becomes the title, its description the
// when-to-use line, and its body the steps. Code blocks (scripts), links, addresses and phone numbers are left out and
// named, so the owner sees what was dropped before adding it; nothing it points at is fetched. Pure and free of Node
// imports, so the Browse more page shows the same preview the server then checks again with cleanSkill.
import { SKILL_CAPS } from "@/core/skill-rules";

/** The most bytes a SKILL.md may be. */
export const SKILL_MD_BYTES = 40_000;

export interface MdImport { title: string; when: string; steps: string; left: string[] }

const PHONE = /\(?\b\d{3}\)?[\s.-]?\d{3}[\s.-]\d{4}\b|\+\d[\d\s-]{7,}\d/g;
const TOKEN_OUT = /@|https?:|www\.|\b[a-z0-9-]+\.(com|net|org|io|co|shop|us|biz|info|app|dev)\b/i;
const s = (n: number, w: string, ws = `${w}s`) => `${n} ${n === 1 ? w : ws}`;

/** The front matter's simple keys (`name: x`, quoted or not, `>` and `|` blocks folded to one line). */
function frontMatter(lines: string[]): Record<string, string> {
  const out: Record<string, string> = {};
  for (let i = 0; i < lines.length; i++) {
    const m = /^([A-Za-z_][\w-]*):\s*(.*)$/.exec(lines[i]);
    if (!m) continue;
    let v = m[2].trim();
    if (v === ">" || v === "|" || v === ">-" || v === "|-") {
      const block: string[] = [];
      while (i + 1 < lines.length && /^\s+\S/.test(lines[i + 1])) block.push(lines[++i].trim());
      v = block.join(" ");
    }
    out[m[1].toLowerCase()] = v.replace(/^(["'])(.*)\1$/, "$2").trim();
  }
  return out;
}

/** "weekly-numbers" → "Weekly numbers". */
const humanize = (name: string) => { const t = name.replace(/[-_]+/g, " ").replace(/\s+/g, " ").trim(); return t ? t[0].toUpperCase() + t.slice(1) : ""; };

/** Cut to `max` at the last sentence end, else the last space, with an ellipsis. */
function shorten(text: string, max: number): string {
  if (text.length <= max) return text;
  const head = text.slice(0, max);
  const dot = Math.max(head.lastIndexOf(". "), head.lastIndexOf("! "), head.lastIndexOf("? "));
  if (dot > max * 0.5) return head.slice(0, dot + 1);
  const sp = head.slice(0, max - 1).lastIndexOf(" ");
  return `${head.slice(0, sp > 0 ? sp : max - 1).trimEnd()}…`;
}

/**
 * A SKILL.md read into a skill's words, with what was left out. Refused when it has no name or description, or when its
 * body, once cleaned, is empty or longer than a skill's steps (cutting steps short would mislead).
 */
export function parseSkillMd(text: unknown): { ok: MdImport } | { problem: string } {
  if (typeof text !== "string" || !text.trim()) return { problem: "That file is empty." };
  if (new TextEncoder().encode(text).length > SKILL_MD_BYTES) return { problem: `A SKILL.md is at most ${SKILL_MD_BYTES / 1000} KB.` };
  const all = text.replace(/^﻿/, "").replace(/\r\n?/g, "\n").split("\n");
  let fm: Record<string, string> = {};
  let body = all;
  if (all[0]?.trim() === "---") {
    const end = all.findIndex((l, i) => i > 0 && l.trim() === "---");
    if (end > 0) { fm = frontMatter(all.slice(1, end)); body = all.slice(end + 1); }
  }
  const left = { code: 0, files: [] as string[], links: 0, other: 0, shortened: [] as string[] };
  // code blocks are scripts or examples that run: never kept
  const kept: string[] = [];
  let inCode = false;
  for (const l of body) {
    if (/^\s*(```|~~~)/.test(l)) { if (!inCode) left.code++; inCode = !inCode; continue; }
    if (!inCode) kept.push(l);
  }
  let title = humanize(fm.name ?? "");
  const h1 = kept.findIndex((l) => /^#\s+\S/.test(l));
  if (h1 >= 0) {
    const head = kept[h1].replace(/^#\s+/, "").trim();
    if (!title) title = head;
    if (head.toLowerCase() === title.toLowerCase() || humanize(head).toLowerCase() === title.toLowerCase()) kept.splice(h1, 1);
  }
  const lines = kept.map((l) => {
    let x = l.replace(/!\[([^\]]*)\]\([^)]*\)/g, () => { left.other++; return ""; });
    x = x.replace(/\[([^\]]*)\]\(([^)]*)\)/g, (_m, label: string, href: string) => {
      if (/^(https?:|mailto:|www\.)/i.test(href.trim())) left.links++;
      else if (href.trim() && !href.trim().startsWith("#")) left.files.push(href.trim().split(/[?#]/)[0].split("/").pop() || href.trim());
      return label;
    });
    x = x.replace(PHONE, () => { left.other++; return ""; });
    x = x.split(/(\s+)/).map((t) => {
      if (!t.trim() || !TOKEN_OUT.test(t)) return t;
      if (/^[`(<\[]?(https?:|www\.)/i.test(t)) left.links++; else left.other++;
      return "";
    }).join("");
    return x.replace(/[ \t]+/g, " ").replace(/\s+([.,;:])/g, "$1").trimEnd();
  });
  const steps = lines.join("\n").replace(/\n{3,}/g, "\n\n").trim();
  if (!title) return { problem: "The SKILL.md needs a name in its front matter." };
  if (!fm.description) return { problem: "The SKILL.md needs a description in its front matter: it becomes the when-to-use line." };
  if (!steps) return { problem: "The SKILL.md has no steps left once its code and links are taken out." };
  if (steps.length > SKILL_CAPS.steps) return { problem: `Its steps are ${steps.length.toLocaleString("en-US")} characters; a skill holds ${SKILL_CAPS.steps.toLocaleString("en-US")}. Shorten the SKILL.md and import it again.` };
  const when0 = fm.description.replace(/\s+/g, " ").trim();
  const when = shorten(when0, SKILL_CAPS.when);
  if (when !== when0) left.shortened.push("the description");
  const title1 = shorten(title, SKILL_CAPS.title);
  if (title1 !== title) left.shortened.push("the name");
  const out: string[] = [];
  if (left.code) out.push(s(left.code, "code block"));
  if (left.files.length) out.push(`${s(left.files.length, "file")} (${[...new Set(left.files)].slice(0, 3).join(", ")})`);
  if (left.links) out.push(s(left.links, "link"));
  if (left.other) out.push(s(left.other, "address or phone number", "addresses or phone numbers"));
  if (left.shortened.length) out.push(`${left.shortened.join(" and ")} shortened`);
  return { ok: { title: title1, when, steps, left: out } };
}

/** "Left out: 1 code block, 1 link", or null when nothing was. */
export const leftWords = (left: readonly string[]) => (left.length ? `Left out: ${left.join(", ")}` : null);
