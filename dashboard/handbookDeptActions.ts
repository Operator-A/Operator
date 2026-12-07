"use server";
// A department's Handbook page (handbook slice 3, docs/handbook.md): saving How we work. Owners only, checked first;
// the page is checked again in code (shape, caps, no links) and kept as saved, audited. The department's rules are
// added and forgotten through the org chart's own actions (orgAddDeptRule, orgForgetDeptRule), also owner only.
import { revalidatePath } from "next/cache";
import { asRole } from "./data";
import { audit } from "@/core/audit";
import { saveDeptPage } from "@/core/handbook";
import { loadOrg } from "@/core/org";

type Result = { ok: boolean; text: string };

export async function saveHowWeWork(deptId: string, fields: Record<string, string>): Promise<Result> {
  const { me, no } = await asRole("owner");
  if (no) return no;
  const o = await loadOrg().catch(() => null);
  const d = o?.departments.find((x) => x.id === String(deptId));
  if (!d) return { ok: false, text: "There's no such department." };
  const r = await saveDeptPage(d.id, fields, me.email);
  if ("problem" in r) return { ok: false, text: r.problem };
  await audit(me, "handbook_dept_page", d.id, { version: r.version });
  revalidatePath("/handbook", "layout");
  return { ok: true, text: `Saved. Agents in ${d.name} read it from their next run.` };
}
