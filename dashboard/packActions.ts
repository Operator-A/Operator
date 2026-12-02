"use server";
// Installing a pack into a running business (docs/packs.md, packs slice 3): a department pack from the Add a
// department sheet, an agent pack into an open seat. The owner only. Nothing here runs or needs Controls: every
// agent lands off duty with its playbook proposed and its chains off, like a hire card (dashboard/proposalActions.ts
// hireInChat); an action is granted only when the owner turned it on on the confirm sheet, and only one the pack
// suggests.
import { revalidatePath } from "next/cache";
import { audit } from "@/core/audit";
import { installAgentPack, installDepartmentPack, installTask, savePackUpdate } from "@/core/pack-install";
import { PACK_ID } from "@/core/pack-rules";
import type { ActionResult } from "./actions";
import { asRole } from "./data";
import { db } from "@/core/db";
import { loadOrg } from "@/core/org";
import { toSave } from "@/core/layout-edit-rules";
import { MAX_WIDGETS, type Widget } from "@/core/widget-rules";
import { checkPack, fileName, fileSize, parsePackText } from "@/core/pack-upload-rules";
import { finishExport, packPreview, type PackPreview } from "@/core/pack-export-rules";
import { exportContext, exportDraftFor, readTarget } from "./packExport";
import { removeOrgPack, saveOrgPack } from "@/core/org-packs";
import { PACKS } from "@/core/packs";
import { OPERATOR_VERSION } from "@/core/version";
import { askFor } from "@/core/connector-requests";
import { taskById } from "@/core/tasks";
import { agentHref } from "./agent-page-rules";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const fail = (e: unknown): ActionResult => ({ ok: false, text: e instanceof Error ? e.message : String(e) });

/** A built-in department pack beside the departments already here. Returns where it went. */
export async function installDeptPack(packId: string): Promise<ActionResult & { href?: string }> {
  const { me, no } = await asRole("owner"); if (no) return no;
  const id = String(packId ?? "");
  if (!PACK_ID.test(id)) return { ok: false, text: "Unknown pack." };
  try {
    const r = await installDepartmentPack(id, me.email);
    await audit(me, "install_pack", id, { department: r.deptId });
    revalidatePath("/", "layout");
    return { ok: true, text: `${r.name} is on the chart. Everything in it starts off.`, href: `/dept/${r.deptId}?installed=1` };
  } catch (e) { return fail(e); }
}

/** A built-in agent pack into an open seat, with the actions the owner turned on (only ones the pack suggests). */
export async function installSeatPack(packId: string, seatId: string, grants: string[], name: string): Promise<ActionResult & { agentId?: string }> {
  const { me, no } = await asRole("owner"); if (no) return no;
  const id = String(packId ?? "");
  if (!PACK_ID.test(id)) return { ok: false, text: "Unknown pack." };
  if (!UUID.test(String(seatId))) return { ok: false, text: "Unknown seat." };
  const asked = (Array.isArray(grants) ? grants : []).map(String).slice(0, 8);
  try {
    const r = await installAgentPack(id, seatId, asked, typeof name === "string" ? name : undefined, me.email);
    await audit(me, "install_pack", id, { seat: seatId, agent: r.agentId, grants: asked });
    revalidatePath("/", "layout");
    return { ok: true, text: `${r.name} sits there now, off duty. Approve its playbook, try it once, then put it on duty.`, agentId: r.agentId };
  } catch (e) { return fail(e); }
}

/**
 * A task from the task list (docs/tasks.md): its department if missing, a seat for it, and its one agent, off duty
 * with nothing granted. Add on the Packs page's Tasks filter (task-first onboarding slice 5); `href` opens the new agent's
 * sheet, where its playbook waits.
 */
export async function pickTask(taskId: string): Promise<ActionResult & { agentId?: string; deptId?: string; href?: string }> {
  const { me, no } = await asRole("owner"); if (no) return no;
  const id = String(taskId ?? "");
  if (!/^[a-z][a-z0-9-]{1,40}$/.test(id)) return { ok: false, text: "Unknown task." };
  try {
    const r = await installTask(id, me.email);
    await audit(me, "install_task", id, { agent: r.agentId, department: r.deptId, new_department: r.newDept });
    revalidatePath("/", "layout");
    return { ok: true, text: `${r.name} is in ${r.deptName}, off duty. Approve its playbook, try it once, then put it on duty.`, agentId: r.agentId, deptId: r.deptId, href: agentHref(r.agentId) };
  } catch (e) { return fail(e); }
}

/** Ask for it on a task coming soon (task-first onboarding slice 5): it goes on the build list, as on /start. */
export async function askTask(taskId: string): Promise<ActionResult> {
  const { me, no } = await asRole("owner"); if (no) return no;
  const t = taskById(String(taskId ?? ""));
  if (!t || t.pack) return { ok: false, text: "That isn’t a task coming soon." };
  try {
    await askFor({ name: t.title, what: "A task asked for on the Packs page", by: me.email });
    await audit(me, "ask_task", t.id);
    return { ok: true, text: `Noted. “${t.title}” is on our build list.` };
  } catch (e) { return fail(e); }
}

/** A newer version of a department's pack, saved as drafts: changed specs wait for a clean try and Go live. */
export async function savePackDrafts(deptId: string): Promise<ActionResult> {
  const { me, no } = await asRole("owner"); if (no) return no;
  const id = String(deptId ?? "");
  if (!/^[a-z][a-z0-9_]{1,39}$/.test(id)) return { ok: false, text: "Unknown department." };
  try {
    const r = await savePackUpdate(id, me.email);
    await audit(me, "update_pack", id, { to: r.to, drafts: r.drafts });
    revalidatePath("/", "layout");
    return { ok: true, text: r.drafts ? `Saved ${r.drafts} draft${r.drafts === 1 ? "" : "s"} from version ${r.to}. Each needs a clean try and your Go live.` : `${r.name} is on version ${r.to}.` };
  } catch (e) { return fail(e); }
}

/**
 * A department's Overview as the layout editor left it (packs slice 5): the owner or an approver. Checked like a
 * pack's layout (core's widgets only, agent numbers only from this department's agents); null or an empty page saves
 * the usual Overview. Nothing runs and nothing is read from a tool: a widget only shows what OPERATOR saved.
 */
export async function saveLayout(deptId: string, items: Widget[] | null): Promise<ActionResult> {
  const { me, no } = await asRole("approver"); if (no) return no;
  const id = String(deptId ?? "");
  if (!/^[a-z][a-z0-9_]{1,39}$/.test(id)) return { ok: false, text: "Unknown department." };
  if (items != null && (!Array.isArray(items) || items.length > MAX_WIDGETS)) return { ok: false, text: `At most ${MAX_WIDGETS} widgets.` };
  try {
    const org = await loadOrg();
    if (!org?.departments.some((d) => d.id === id)) return { ok: false, text: "Unknown department." };
    const agents = org.seats.filter((s) => s.departmentId === id && s.agentId).map((s) => s.agentId!);
    const { layout, problems } = toSave(items, agents);
    if (problems.length) return { ok: false, text: `Not saved: ${problems.slice(0, 3).join("; ")}` };
    const up = await db().from("departments").update({ overview: layout }).eq("id", id).select("id");
    if (up.error) throw new Error(up.error.message);
    if (!up.data?.length) return { ok: false, text: "Unknown department." };
    await audit(me, "edit_layout", id, { widgets: layout ? layout.flat().length : 0, usual: layout == null });
    revalidatePath(`/dept/${id}`);
    return { ok: true, text: layout ? "Layout saved." : "Back to the usual Overview." };
  } catch (e) { return fail(e); }
}

/** What checking an uploaded pack found: what it holds, or every reason it's refused. */
export type UploadCheck = { ok: true; id: string; name: string; holds: string[]; preview: PackPreview; text: string } | { ok: false; problems: string[]; text: string };

/**
 * An uploaded pack file (packs slice 6): checked by the same code as the built-in packs, and with `save`, kept in this
 * business's packs. The owner only. Saving adds nothing to the business: it's added from its page, like any pack.
 */
export async function uploadPack(text: string, save: boolean): Promise<UploadCheck> {
  const { me, no } = await asRole("owner"); if (no) return { ok: false, problems: [no.text], text: no.text };
  const parsed = parsePackText(String(text ?? ""));
  if ("problem" in parsed) return { ok: false, problems: [parsed.problem], text: parsed.problem };
  const c = checkPack(parsed.raw, OPERATOR_VERSION, PACKS.map((p) => p.id));
  if ("problems" in c) return { ok: false, problems: c.problems, text: "Not saved." };
  // what it adds, read the same way as the Export page's preview ("Pages instead of drawers" slice 5)
  if (!save) return { ok: true, id: c.pack.id, name: c.pack.name, holds: c.holds, preview: packPreview(c.pack), text: "Checked." };
  try {
    const r = await saveOrgPack(parsed.raw, me.email, "upload");
    await audit(me, "upload_pack", r.pack.id, { kind: r.pack.kind, version: r.pack.version, replaced: r.replaced });
    revalidatePath("/packs", "layout");
    return { ok: true, id: r.pack.id, name: r.pack.name, holds: c.holds, preview: packPreview(r.pack), text: `${r.pack.name} is in your packs${r.replaced ? `, replacing the older version` : ""}. Nothing is added to your business until you add it.` };
  } catch (e) { const m = e instanceof Error ? e.message : String(e); return { ok: false, problems: [m], text: m }; }
}

/** Takes an uploaded or exported pack out of this business's packs. Departments and agents added from it stay. */
export async function removeUploadedPack(packId: string): Promise<ActionResult & { href?: string }> {
  const { me, no } = await asRole("owner"); if (no) return no;
  const id = String(packId ?? "");
  if (!PACK_ID.test(id)) return { ok: false, text: "Unknown pack." };
  try {
    if (!(await removeOrgPack(id))) return { ok: false, text: "That pack isn’t in your packs." };
    await audit(me, "remove_pack", id);
    revalidatePath("/packs", "layout");
    return { ok: true, text: "Removed from your packs. Anything you added from it stays.", href: "/packs" };
  } catch (e) { return fail(e); }
}

/** An export's result: the file and what it passed, or every reason it isn't ready. */
export type ExportResult = { ok: true; file: string; name: string; size: string; version: number; id: string; text: string } | { ok: false; problems: string[]; text: string };

/**
 * A department ("dept") or one of its agents ("agent:<id>") as a pack file (packs slice 6): worked out in code from
 * what's live, each word that names the business replaced by what the owner picked, and checked like an upload.
 * With `save`, the file is also kept in this business's packs. The owner only, since a pack holds every instruction its
 * agents are given. Nothing in the department or its agents changes.
 */
export async function exportPack(deptId: string, target: string, head: { name: string; about: string; author?: string }, replace: Record<string, string>, save: boolean): Promise<ExportResult> {
  const { me, no } = await asRole("owner"); if (no) return { ok: false, problems: [no.text], text: no.text };
  const dept = String(deptId ?? "");
  const t = /^[a-z][a-z0-9_]{1,39}$/.test(dept) ? readTarget(String(target ?? ""), dept) : null;
  if (!t) return { ok: false, problems: ["Unknown department or agent."], text: "Unknown department or agent." };
  const name = String(head?.name ?? "").replace(/\s+/g, " ").trim().slice(0, 60), about = String(head?.about ?? "").replace(/\s+/g, " ").trim().slice(0, 200);
  if (!name || !about) return { ok: false, problems: ["Give the pack a name and say what it does."], text: "Not ready." };
  // the name the owner chose to show with the file; blank keeps "An OPERATOR user"
  const author = String(head?.author ?? "").replace(/\s+/g, " ").trim().slice(0, 60) || undefined;
  const rep = Object.fromEntries(Object.entries(replace && typeof replace === "object" ? replace : {}).slice(0, 40).map(([k, v]) => [String(k).slice(0, 80), String(v ?? "").slice(0, 80)]));
  try {
    const [r, ctx] = await Promise.all([exportDraftFor(t, { name, about, author }), exportContext()]);
    if (!r) return { ok: false, problems: ["That department or agent isn’t there any more."], text: "Not ready." };
    const done = finishExport(r.draft, { words: r.words, replace: rep, ...ctx });
    if ("problems" in done) return { ok: false, problems: done.problems, text: "Not ready." };
    const p = done.pack;
    if (save) await saveOrgPack(p, me.email, "export");
    await audit(me, "export_pack", p.id, { from: "dept" in t ? `dept:${t.dept}` : `agent:${t.agent}`, kind: p.kind, version: p.version, saved: save, words: Object.keys(rep).length });
    if (save) revalidatePath("/packs", "layout");
    return { ok: true, file: JSON.stringify(p, null, 2), name: fileName(p), size: fileSize(p), version: p.version, id: p.id, text: save ? `${p.name} is in your packs.` : "Ready." };
  } catch (e) { const m = e instanceof Error ? e.message : String(e); return { ok: false, problems: [m], text: m }; }
}
