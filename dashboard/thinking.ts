import "server-only";
// What the thinking model switcher shows (docs/thinking-model.md, decided 2026-12-21): the pick, the effort, and every listed
// model grouped by maker with its cost per typical reply at each effort, worked out in code. Read once in the frame's round.
import { MODEL_LIST } from "@/integrations/models";
import { FILE_READERS } from "@/core/job-desk-rules";
import { thinkingNow } from "@/core/thinking";
import { EFFORTS, centsWords, replyCents, shortLabel, type Effort } from "@/core/thinking-rules";
import type { ThinkingView } from "@/dashboard/thinking-view";

const MAKERS: readonly { provider: string; name: string; href: string }[] = [
  { provider: "anthropic", name: "Claude", href: "/connections/ai/claude" },
  { provider: "openai", name: "OpenAI", href: "/connections/ai/models" },
  { provider: "google", name: "Google", href: "/connections/ai/models" },
  { provider: "xai", name: "xAI", href: "/connections/ai/models" },
  { provider: "gateway", name: "AI Gateway", href: "/connections/ai/gateway" },
];

/** The switcher's view for this business. `canEdit`: the member is an owner. */
export async function thinkingView(canEdit: boolean): Promise<ThinkingView> {
  const now = await thinkingNow();
  const ready = new Set(now.order);
  const cost = (m: (typeof MODEL_LIST)[number]) => Object.fromEntries(EFFORTS.map((e) => [e.id, centsWords(replyCents(m, e.id))])) as Record<Effort, string>;
  const groups = MAKERS.flatMap((g) => {
    const models = MODEL_LIST.filter((m) => m.provider === g.provider);
    if (!models.length) return [];
    const keyed = models.some((m) => ready.has(m.id));
    // the AI Gateway's models show only once its key is saved: the same makers' models are listed above
    if (g.provider === "gateway" && !keyed) return [];
    return [{
      maker: g.name, keyed, href: g.href,
      rows: models.map((m) => ({ id: m.id, label: m.label, short: shortLabel(m.label), files: FILE_READERS[m.id] ? "Reads PDFs and pictures" : "Can’t read PDFs or pictures", cost: cost(m) })),
    }];
  });
  return { model: now.model, picked: now.setting.model, effort: now.setting.effort, canEdit, groups };
}
