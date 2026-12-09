"use server";
// Avery's chat (docs/company-mode.md, slice 5). Checks the login again. A message makes real model
// calls, so it also needs DASHBOARD_CONTROLS=on. Avery can only answer, save a rule in the owner's words
// and file a proposal; see core/avery-chat.ts.
import { revalidatePath } from "next/cache";
import { askAvery, type ChatAnswer } from "@/core/avery-chat";
import { cleanMessage } from "@/core/chat-rules";
import { talkToHead } from "@/core/head-chat";
import { asRole } from "./data";
import { withActor } from "@/core/actor";
import { controlsOn } from "./session";
import { selfOrigin } from "./aiConnect";

export async function sendToAvery(raw: string): Promise<ChatAnswer> {
  const none = (reply: string): ChatAnswer => ({ ok: false, reply, notes: [], runId: null, costUsd: 0, kept: false });
  const { me, no } = await asRole("approver");
  if (no) return none(no.text);
  if (!controlsOn()) return none("Real runs are switched off on this OPERATOR, so I can’t answer: each message is a real model call. Whoever runs it can turn them on.");
  const m = cleanMessage(raw);
  if ("problem" in m) return none(m.problem);
  try {
    const origin = await selfOrigin();
    const a = await withActor(me.email, () => askAvery(m.text, { origin, askedBy: me.email }));
    revalidatePath("/", "layout");
    return a;
  } catch (e) { return none(`Something went wrong: ${(e instanceof Error ? e.message : String(e)).slice(0, 200)}`); }
}

/** A message to a department's head (docs/department-pages.md, slice 2): the same checks as Avery's chat. */
export async function sendToHead(deptId: string, raw: string): Promise<ChatAnswer> {
  const none = (reply: string): ChatAnswer => ({ ok: false, reply, notes: [], runId: null, costUsd: 0, kept: false });
  const { me, no } = await asRole("approver");
  if (no) return none(no.text);
  if (!controlsOn()) return none("Real runs are switched off on this OPERATOR, so the head can’t answer: each message is a real model call. Whoever runs it can turn them on.");
  const m = cleanMessage(raw);
  if ("problem" in m) return none(m.problem);
  const id = String(deptId ?? "").slice(0, 60);
  try {
    const origin = await selfOrigin();
    const a = await withActor(me.email, () => talkToHead(id, m.text, { origin, askedBy: me.email }));
    revalidatePath(`/dept/${id}`, "layout");
    return a;
  } catch (e) { return none(`Something went wrong: ${(e instanceof Error ? e.message : String(e)).slice(0, 200)}`); }
}
